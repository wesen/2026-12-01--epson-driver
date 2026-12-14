// Package ipp is the small part of the Internet Printing Protocol that Proofsheet needs.
package ipp

import (
	"encoding/binary"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// Operations.
const (
	PrintJob             = 0x0002
	ValidateJob          = 0x0004
	CancelJob            = 0x0008
	GetJobAttributes     = 0x0009
	GetJobs              = 0x000a
	GetPrinterAttributes = 0x000b
)

// Value types.
const (
	tagOperation, tagJob, tagEnd   = 0x01, 0x02, 0x03
	tagInteger                     = 0x21
	tagBoolean                     = 0x22
	tagEnum                        = 0x23
	tagName                        = 0x42
	tagKeyword                     = 0x44
	tagURI                         = 0x45
	tagCharset                     = 0x47
	tagLanguage                    = 0x48
	tagMime                        = 0x49
	tagBegin, tagMember, tagEndSet = 0x34, 0x4a, 0x37 // values inside a value
)

// Request builds one message.
type Request struct{ b []byte }

func NewRequest(op uint16, id uint32) *Request {
	r := &Request{b: []byte{2, 0}}
	r.b = binary.BigEndian.AppendUint16(r.b, op)
	r.b = binary.BigEndian.AppendUint32(r.b, id)
	r.b = append(r.b, tagOperation)
	r.add(tagCharset, "attributes-charset", "utf-8")
	r.add(tagLanguage, "attributes-natural-language", "en")
	return r
}
func (r *Request) raw(tag byte, name string, value []byte) {
	r.b = append(r.b, tag)
	r.b = binary.BigEndian.AppendUint16(r.b, uint16(len(name)))
	r.b = append(r.b, name...)
	r.b = binary.BigEndian.AppendUint16(r.b, uint16(len(value)))
	r.b = append(r.b, value...)
}
func (r *Request) add(tag byte, name string, values ...string) *Request {
	for i, v := range values {
		if i > 0 {
			name = ""
		}
		r.raw(tag, name, []byte(v))
	}
	return r
}
func (r *Request) integer(name string, v int) *Request {
	r.raw(tagInteger, name, binary.BigEndian.AppendUint32(nil, uint32(int32(v))))
	return r
}
func (r *Request) jobGroup() *Request { r.b = append(r.b, tagJob); return r }
func (r *Request) bytes() []byte      { return append(r.b, tagEnd) }

// Response is a decoded answer. Attributes of all groups are in one table; values are text.
type Response struct {
	Status uint16
	Attr   map[string][]string
	// Sets are values that consist of named values, such as a paper with its size and type. A value
	// inside a value inside has both names: "media-size/x-dimension". Of several values, the first is kept.
	Sets map[string][]map[string]string
	// Jobs has a table for each job in the answer.
	Jobs []map[string][]string
}

func (r Response) First(name string) string { return first(r.Attr, name) }

func first(attr map[string][]string, name string) string {
	if v := attr[name]; len(v) > 0 {
		return v[0]
	}
	return ""
}

var errShort = errors.New("the printer's answer is damaged")

func decode(b []byte) (Response, error) {
	r := Response{Attr: map[string][]string{}, Sets: map[string][]map[string]string{}}
	if len(b) < 8 {
		return r, errShort
	}
	r.Status = binary.BigEndian.Uint16(b[2:])
	b = b[8:]
	take := func() ([]byte, bool) {
		if len(b) < 2 {
			return nil, false
		}
		n := int(binary.BigEndian.Uint16(b))
		if len(b) < 2+n {
			return nil, false
		}
		v := b[2 : 2+n]
		b = b[2+n:]
		return v, true
	}
	last := ""
	var job map[string][]string // the one that is being read
	var set map[string]string   // the one that is being read
	var path []string           // names of the open sets inside it, and then of the next value
	for len(b) > 0 {
		tag := b[0]
		b = b[1:]
		if tag == tagEnd {
			return r, nil
		}
		if tag < 0x10 { // a new group
			last, set, job = "", nil, nil
			if tag == tagJob {
				job = map[string][]string{}
				r.Jobs = append(r.Jobs, job)
			}
			continue
		}
		name, ok := take()
		if !ok {
			return r, errShort
		}
		value, ok := take()
		if !ok {
			return r, errShort
		}
		if len(name) > 0 && set == nil {
			last = string(name)
		}
		switch {
		case tag == tagBegin && set == nil:
			set, path = map[string]string{}, []string{""}
			continue
		case tag == tagBegin:
			path = append(path, "")
			continue
		case tag == tagEndSet && set == nil: // ends nothing
			continue
		case tag == tagEndSet:
			if path = path[:len(path)-1]; len(path) == 0 {
				if last != "" {
					r.Sets[last] = append(r.Sets[last], set)
				}
				set = nil
			}
			continue
		case tag == tagMember && set != nil:
			path[len(path)-1] = string(value)
			continue
		case set != nil:
			k := strings.Join(path, "/")
			if _, there := set[k]; !there {
				set[k] = text(tag, value)
			}
			continue
		}
		if last != "" {
			r.Attr[last] = append(r.Attr[last], text(tag, value))
			if job != nil {
				job[last] = append(job[last], text(tag, value))
			}
		}
	}
	return r, errShort
}

var states = map[string]map[uint32]string{
	"printer-state": {3: "idle", 4: "processing", 5: "stopped"},
	"job-state":     {3: "pending", 4: "pending-held", 5: "processing", 6: "processing-stopped", 7: "canceled", 8: "aborted", 9: "completed"},
}

// State gives a state its name.
func (r Response) State(name string) string { return state(r.Attr, name) }

func state(attr map[string][]string, name string) string {
	n, err := strconv.ParseUint(first(attr, name), 10, 32)
	if err != nil {
		return ""
	}
	if s := states[name][uint32(n)]; s != "" {
		return s
	}
	return "unknown state " + strconv.FormatUint(n, 10)
}

func text(tag byte, v []byte) string {
	switch {
	case (tag == tagInteger || tag == tagEnum) && len(v) == 4:
		return strconv.Itoa(int(int32(binary.BigEndian.Uint32(v))))
	case tag == tagBoolean && len(v) == 1:
		return strconv.FormatBool(v[0] != 0)
	case tag < 0x40 && tag >= 0x20:
		return fmt.Sprintf("% x", v)
	}
	return strings.ToValidUTF8(string(v), "?")
}

// StatusCanceled is the answer to a Print-Job that was canceled while its data was on its way.
const StatusCanceled = 0x0508

// StatusText explains an error status.
func StatusText(s uint16) string {
	names := map[uint16]string{
		0x0400: "bad request", 0x0401: "forbidden", 0x0402: "not authenticated", 0x0403: "not authorized", 0x0404: "not possible", 0x0406: "not found",
		0x040a: "document format not supported", 0x040b: "attributes or values not supported", 0x0500: "internal error", 0x0501: "operation not supported",
		0x0502: "service unavailable", 0x0503: "version not supported", 0x0504: "device error", 0x0505: "temporary error", 0x0506: "not accepting jobs", 0x0507: "busy", StatusCanceled: "the job was canceled",
	}
	if n := names[s]; n != "" {
		return n
	}
	return fmt.Sprintf("status %#04x", s)
}
