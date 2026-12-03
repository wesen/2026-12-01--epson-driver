package mdns

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"slices"
	"strings"
	"syscall"
	"time"
)

// Printer found on the network.
type Printer struct {
	Name  string `json:"name"`
	Model string `json:"model"`
	URI   string `json:"uri"`
}

// Group is where questions go. Tests change it.
var Group = &net.UDPAddr{IP: net.IPv4(224, 0, 0, 251), Port: 5353}

// sockets makes one socket for each network, because a question goes out on one network only.
func sockets() ([]*net.UDPConn, error) {
	var out []*net.UDPConn
	if Group.IP.IsLoopback() {
		c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
		return []*net.UDPConn{c}, err
	}
	all, err := net.Interfaces()
	if err != nil {
		return nil, err
	}
	for _, f := range all {
		if f.Flags&net.FlagUp == 0 || f.Flags&net.FlagMulticast == 0 || f.Flags&net.FlagLoopback != 0 || f.Flags&net.FlagPointToPoint != 0 {
			continue
		}
		addrs, _ := f.Addrs()
		for _, a := range addrs {
			ip, ok := a.(*net.IPNet)
			if !ok || ip.IP.To4() == nil {
				continue
			}
			c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: ip.IP.To4()})
			if err != nil {
				continue
			}
			if raw, err := c.SyscallConn(); err == nil {
				_ = raw.Control(func(fd uintptr) {
					_ = syscall.SetsockoptInet4Addr(int(fd), syscall.IPPROTO_IP, syscall.IP_MULTICAST_IF, [4]byte(ip.IP.To4()))
				})
			}
			out = append(out, c)
			break
		}
	}
	if len(out) == 0 {
		return nil, errors.New("there is no network")
	}
	return out, nil
}

// ask sends questions and hands every answer to got, until got says stop or the time is over.
// next may return more questions, which are asked then.
func ask(ctx context.Context, wait time.Duration, first []question, got func([]record) (more []question, stop bool)) error {
	conns, err := sockets()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, wait)
	defer cancel()
	answers := make(chan []record)
	for _, c := range conns {
		defer c.Close()
		go func() {
			b := make([]byte, 9000)
			for {
				n, _, err := c.ReadFromUDP(b)
				if err != nil {
					return
				}
				if rs, _ := parse(b[:n]); len(rs) > 0 {
					select {
					case answers <- rs:
					case <-ctx.Done():
						return
					}
				}
			}
		}()
	}
	send := func(qs []question) {
		if len(qs) > 0 {
			for _, c := range conns {
				_, _ = c.WriteToUDP(query(qs...), Group)
			}
		}
	}
	send(first)
	again := time.NewTicker(wait / 3) // a question can get lost
	defer again.Stop()
	for {
		select {
		case rs := <-answers:
			more, stop := got(rs)
			if stop {
				return nil
			}
			send(more)
		case <-again.C:
			send(first)
		case <-ctx.Done():
			return nil
		}
	}
}

// Lookup finds the address of a .local name.
func Lookup(ctx context.Context, host string, wait time.Duration) (netip.Addr, error) {
	var found netip.Addr
	err := ask(ctx, wait, []question{{host, typeA}}, func(rs []record) ([]question, bool) {
		for _, r := range rs {
			if r.typ == typeA && r.addr.IsValid() && strings.EqualFold(r.name, strings.TrimSuffix(host, ".")) {
				found = r.addr
			}
		}
		return nil, found.IsValid()
	})
	if err == nil && !found.IsValid() {
		err = fmt.Errorf("%s was not found on the network", host)
	}
	return found, err
}

const ipps, plain = "_ipps._tcp.local", "_ipp._tcp.local"

// Find lists the printers that answer.
func Find(ctx context.Context, wait time.Duration) ([]Printer, error) {
	type found struct {
		host string
		port int
		txt  map[string]string
	}
	seen, asked := map[string]*found{}, map[string]bool{}
	err := ask(ctx, wait, []question{{ipps, typePTR}, {plain, typePTR}}, func(rs []record) (more []question, _ bool) {
		for _, r := range rs {
			name := r.name
			if r.typ == typePTR && (r.name == ipps || r.name == plain) {
				name = r.target
			} else if r.typ != typeSRV && r.typ != typeTXT || !(strings.HasSuffix(name, ipps) || strings.HasSuffix(name, plain)) {
				continue
			}
			f := seen[name]
			if f == nil {
				f = &found{}
				seen[name] = f
			}
			if r.typ == typeSRV {
				f.host, f.port = r.target, r.port
			}
			if r.typ == typeTXT {
				f.txt = r.txt
			}
		}
		for name, f := range seen {
			if (f.host == "" || f.txt == nil) && !asked[name] {
				asked[name] = true
				more = append(more, question{name, typeSRV}, question{name, typeTXT})
			}
		}
		return more, false
	})
	byName := map[string]Printer{}
	for full, f := range seen {
		if f.host == "" || f.port == 0 || f.txt == nil {
			continue
		}
		scheme, service := "ipp", plain
		if strings.HasSuffix(full, "."+ipps) {
			scheme, service = "ipps", ipps
		}
		p := Printer{Name: strings.TrimSuffix(full, "."+service), Model: f.txt["ty"], URI: fmt.Sprintf("%s://%s:%d/%s", scheme, f.host, f.port, strings.TrimPrefix(f.txt["rp"], "/"))}
		if old, ok := byName[p.Name]; !ok || strings.HasPrefix(p.URI, "ipps:") && !strings.HasPrefix(old.URI, "ipps:") {
			byName[p.Name] = p
		}
	}
	out := []Printer{}
	for _, p := range byName {
		out = append(out, p)
	}
	slices.SortFunc(out, func(a, b Printer) int { return strings.Compare(a.Name, b.Name) })
	return out, err
}

// Dial connects to host:port and finds .local names itself if the system can't.
func Dial(ctx context.Context, network, address string) (net.Conn, error) {
	d := net.Dialer{Timeout: 10 * time.Second}
	host, port, err := net.SplitHostPort(address)
	if err != nil || !strings.HasSuffix(strings.ToLower(strings.TrimSuffix(host, ".")), ".local") {
		return d.DialContext(ctx, network, address)
	}
	if ip, err := Lookup(ctx, host, 3*time.Second); err == nil {
		return d.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
	}
	return d.DialContext(ctx, network, address)
}
