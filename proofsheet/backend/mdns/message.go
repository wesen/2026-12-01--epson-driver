// Package mdns finds printers and .local names on the home network (multicast DNS, RFC 6762 and 6763).
package mdns

import (
	"encoding/binary"
	"errors"
	"net/netip"
	"strings"
)

const (
	typeA, typePTR, typeTXT, typeSRV = 1, 12, 16, 33
	classIN, unicastReply            = 1, 0x8000
)

type question struct {
	name string
	typ  uint16
}

func appendName(b []byte, name string) []byte {
	for _, label := range strings.Split(strings.TrimSuffix(name, "."), ".") {
		if n := len(label); n > 0 && n < 64 {
			b = append(append(b, byte(n)), label...)
		}
	}
	return append(b, 0)
}

func query(qs ...question) []byte {
	b := make([]byte, 12)
	binary.BigEndian.PutUint16(b[4:], uint16(len(qs)))
	for _, q := range qs {
		b = appendName(b, q.name)
		b = binary.BigEndian.AppendUint16(b, q.typ)
		b = binary.BigEndian.AppendUint16(b, classIN|unicastReply)
	}
	return b
}

type record struct {
	name   string
	typ    uint16
	target string            // PTR, SRV
	port   int               // SRV
	txt    map[string]string // TXT
	addr   netip.Addr        // A
}

var errDamaged = errors.New("damaged answer")

// name reads a name at i, following pointers. Dots and backslashes inside a label are kept as they are,
// which is fine here: names are only compared, shown, or looked up as one host.
func readName(b []byte, i int) (string, int, error) {
	var labels []string
	end, jumps, size := -1, 0, 0
	for {
		if i >= len(b) {
			return "", 0, errDamaged
		}
		n := int(b[i])
		switch {
		case n == 0:
			if end < 0 {
				end = i + 1
			}
			return strings.Join(labels, "."), end, nil
		case n&0xc0 == 0xc0:
			if i+1 >= len(b) || jumps > 30 {
				return "", 0, errDamaged
			}
			if end < 0 {
				end = i + 2
			}
			i = (n&0x3f)<<8 | int(b[i+1])
			jumps++
		case n > 63:
			return "", 0, errDamaged
		default:
			size += n + 1
			if i+1+n > len(b) || size > 255 {
				return "", 0, errDamaged
			}
			labels = append(labels, string(b[i+1:i+1+n]))
			i += 1 + n
		}
	}
}

func parse(b []byte) ([]record, error) {
	if len(b) < 12 || b[2]&0x80 == 0 {
		return nil, errDamaged
	}
	u16 := func(i int) int { return int(binary.BigEndian.Uint16(b[i:])) }
	i, err := 12, error(nil)
	for range u16(4) {
		if _, i, err = readName(b, i); err != nil || i+4 > len(b) {
			return nil, errDamaged
		}
		i += 4
	}
	var out []record
	for range u16(6) + u16(8) + u16(10) {
		var r record
		if r.name, i, err = readName(b, i); err != nil || i+10 > len(b) {
			return out, errDamaged
		}
		r.typ = uint16(u16(i))
		n := u16(i + 8)
		i += 10
		if i+n > len(b) {
			return out, errDamaged
		}
		d := b[i : i+n]
		switch r.typ {
		case typeA:
			if n == 4 {
				r.addr = netip.AddrFrom4([4]byte(d))
			}
		case typePTR:
			if r.target, _, err = readName(b, i); err != nil {
				return out, err
			}
		case typeSRV:
			if n < 7 {
				return out, errDamaged
			}
			r.port = u16(i + 4)
			if r.target, _, err = readName(b, i+6); err != nil {
				return out, err
			}
		case typeTXT:
			r.txt = map[string]string{}
			for len(d) > 0 {
				l := int(d[0])
				if 1+l > len(d) {
					break
				}
				k, v, _ := strings.Cut(string(d[1:1+l]), "=")
				r.txt[strings.ToLower(k)] = v
				d = d[1+l:]
			}
		}
		out = append(out, r)
		i += n
	}
	return out, nil
}
