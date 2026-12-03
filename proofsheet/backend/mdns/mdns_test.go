package mdns

import (
	"context"
	"encoding/binary"
	"net"
	"testing"
	"time"
)

func rr(name string, typ uint16, data []byte) []byte {
	b := appendName(nil, name)
	b = binary.BigEndian.AppendUint16(b, typ)
	b = append(b, 0, 1, 0, 0, 0, 60)
	b = binary.BigEndian.AppendUint16(b, uint16(len(data)))
	return append(b, data...)
}
func reply(rrs ...[]byte) []byte {
	b := make([]byte, 12)
	b[2] = 0x84
	binary.BigEndian.PutUint16(b[6:], uint16(len(rrs)))
	for _, r := range rrs {
		b = append(b, r...)
	}
	return b
}
func srv(port int, host string) []byte {
	return appendName([]byte{0, 0, 0, 0, byte(port >> 8), byte(port)}, host)
}
func txt(kv ...string) (b []byte) {
	for _, s := range kv {
		b = append(append(b, byte(len(s))), s...)
	}
	return
}

// A fake network: answers the service question with names only, and details when asked for them.
func fake(t *testing.T) {
	c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	old := Group
	Group = c.LocalAddr().(*net.UDPAddr)
	t.Cleanup(func() { c.Close(); Group = old })
	go func() {
		b := make([]byte, 9000)
		for {
			n, from, err := c.ReadFromUDP(b)
			if err != nil {
				return
			}
			name, i, _ := readName(b[:n], 12)
			_, _ = c.WriteToUDP([]byte("junk"), from)
			switch {
			case name == ipps:
				_, _ = c.WriteToUDP(reply(rr(ipps, typePTR, appendName(nil, "EPSON Photo."+ipps)), rr(plain, typePTR, appendName(nil, "EPSON Photo."+plain)),
					rr("EPSON Photo."+plain, typeSRV, srv(631, "EPSON01.local")), rr("EPSON Photo."+plain, typeTXT, txt("rp=ipp/print", "ty=EPSON ET-8550 Series"))), from)
			case name == "EPSON Photo."+ipps:
				_, _ = c.WriteToUDP(reply(rr(name, typeSRV, srv(631, "EPSON01.local")), rr(name, typeTXT, txt("rp=ipp/print", "ty=EPSON ET-8550 Series", "note="))), from)
			case name == "EPSON01.local" && b[i+1] == typeA:
				_, _ = c.WriteToUDP(reply(rr("epson01.local", typeA, []byte{127, 0, 0, 9})), from)
			}
		}
	}()
}

func TestFindAndLookup(t *testing.T) {
	fake(t)
	got, err := Find(context.Background(), 300*time.Millisecond)
	if err != nil || len(got) != 1 || got[0] != (Printer{"EPSON Photo", "EPSON ET-8550 Series", "ipps://EPSON01.local:631/ipp/print"}) {
		t.Errorf("%+v %v", got, err)
	}
	if ip, err := Lookup(context.Background(), "EPSON01.local", time.Second); err != nil || ip.String() != "127.0.0.9" {
		t.Error(ip, err)
	}
	if _, err := Lookup(context.Background(), "nobody.local", 100*time.Millisecond); err == nil {
		t.Error("found nobody")
	}
}

func TestDamaged(t *testing.T) {
	good := reply(rr("a.local", typeA, []byte{1, 2, 3, 4}), rr(ipps, typePTR, []byte{0xc0, 12}))
	if rs, err := parse(good); err != nil || len(rs) != 2 || rs[1].target != "a.local" {
		t.Fatal(rs, err)
	}
	for n := range good {
		_, _ = parse(good[:n])
	}
	loop := reply(append([]byte{0xc0, 12}, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0))
	if _, err := parse(loop); err == nil {
		t.Error("accepted a name that points to itself")
	}
}

func FuzzParse(f *testing.F) {
	f.Add(reply(rr("a.local", typeA, []byte{1, 2, 3, 4}), rr("x."+ipps, typeSRV, srv(631, "h.local")), rr("x."+ipps, typeTXT, txt("a=b"))))
	f.Fuzz(func(t *testing.T, b []byte) { _, _ = parse(b) })
}
