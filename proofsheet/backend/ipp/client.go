package ipp

import (
	"bytes"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

// Printer is one printer's address.
type Printer struct {
	URI  string
	post string
	http *http.Client
}

// NotSent means that the connection never came about, so nothing can have been printed.
type NotSent struct{ Err error }

func (e NotSent) Error() string { return e.Err.Error() }
func (e NotSent) Unwrap() error { return e.Err }

// Dialer connects to host:port. It can be replaced to find .local names.
type Dialer func(ctx context.Context, network, address string) (net.Conn, error)

// Open checks an address like ipps://name.local:631/ipp/print.
func Open(uri string, dial Dialer) (*Printer, error) {
	bad := errors.New("the printer address should look like ipps://name.local:631/ipp/print")
	u, err := url.Parse(uri)
	if err != nil || (u.Scheme != "ipp" && u.Scheme != "ipps") || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, bad
	}
	port := u.Port()
	if port == "" {
		port = "631"
	}
	if n, err := strconv.Atoi(port); err != nil || n < 1 || n > 65535 {
		return nil, bad
	}
	scheme, path := "http", u.EscapedPath()
	if u.Scheme == "ipps" {
		scheme = "https"
	}
	if path == "" {
		path = "/"
	}
	if dial == nil {
		dial = (&net.Dialer{Timeout: 10 * time.Second}).DialContext
	}
	// Linux would take several megabytes at once, and the progress would say that they were sent.
	connect := func(ctx context.Context, network, address string) (net.Conn, error) {
		c, err := dial(ctx, network, address)
		if t, ok := c.(*net.TCPConn); ok {
			_ = t.SetWriteBuffer(128 << 10)
		}
		return c, err
	}
	// Printers make their own certificates, which nobody can check. Old ones need older ciphers.
	var ciphers []uint16
	for _, c := range append(tls.CipherSuites(), tls.InsecureCipherSuites()...) {
		if !strings.Contains(c.Name, "RC4") && !strings.Contains(c.Name, "3DES") {
			ciphers = append(ciphers, c.ID)
		}
	}
	return &Printer{URI: uri, post: scheme + "://" + net.JoinHostPort(u.Hostname(), port) + path, http: &http.Client{
		Transport: &http.Transport{
			DialContext: connect, DisableKeepAlives: true, DisableCompression: true, TLSHandshakeTimeout: 15 * time.Second,
			TLSClientConfig: &tls.Config{InsecureSkipVerify: true, MinVersion: tls.VersionTLS12, CipherSuites: ciphers},
			TLSNextProto:    map[string]func(string, *tls.Conn) http.RoundTripper{}, // no HTTP/2, so nothing is sent twice
		},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}, nil
}

var id atomic.Uint32

func (p *Printer) request(op uint16) *Request {
	return NewRequest(op, id.Add(1)).add(tagURI, "printer-uri", p.URI)
}

// counter tells how much of a document went out.
type counter struct {
	io.Reader
	n    int64
	tell func(int64)
}

func (c *counter) Read(b []byte) (int, error) {
	n, err := c.Reader.Read(b)
	if c.n += int64(n); n > 0 && c.tell != nil {
		c.tell(c.n)
	}
	return n, err
}

// do sends a request, and after it the parts of a document.
func (p *Printer) do(ctx context.Context, r *Request, document [][]byte, sent func(int64)) (Response, error) {
	head := r.bytes()
	parts, size := make([]io.Reader, len(document)), int64(len(head))
	for i, d := range document {
		parts[i] = bytes.NewReader(d)
		size += int64(len(d))
	}
	body := io.MultiReader(bytes.NewReader(head), &counter{Reader: io.MultiReader(parts...), tell: sent})
	connected := false
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{GotConn: func(httptrace.GotConnInfo) { connected = true }})
	q, err := http.NewRequestWithContext(ctx, http.MethodPost, p.post, io.NopCloser(body))
	if err != nil {
		return Response{}, NotSent{err}
	}
	q.ContentLength = size
	q.Header.Set("Content-Type", "application/ipp")
	q.Header.Set("User-Agent", "Proofsheet")
	a, err := p.http.Do(q)
	if err != nil {
		var u *url.Error
		if errors.As(err, &u) {
			err = u.Err
		}
		if !connected {
			return Response{}, NotSent{fmt.Errorf("the printer can't be reached (%w)", err)}
		}
		return Response{}, fmt.Errorf("the connection broke (%w)", err)
	}
	defer a.Body.Close()
	if a.StatusCode != http.StatusOK {
		return Response{}, fmt.Errorf("the printer answered with HTTP status %d", a.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(a.Body, 1<<20))
	if err != nil {
		return Response{}, fmt.Errorf("the connection broke (%w)", err)
	}
	return decode(b)
}

// Refused is an answer of the printer that says no.
type Refused struct{ Status uint16 }

func (e Refused) Error() string { return "the printer said no: " + StatusText(e.Status) }

func check(r Response, err error) (Response, error) {
	if err == nil && r.Status >= 0x0400 {
		return r, Refused{r.Status}
	}
	return r, err
}

// Attributes reads the printer's attributes. It does not print.
func (p *Printer) Attributes(ctx context.Context, names ...string) (Response, error) {
	return check(p.do(ctx, p.request(GetPrinterAttributes).add(tagKeyword, "requested-attributes", names...), nil, nil))
}

const user, format = "proofsheet", "application/vnd.epson.escpr"

func (p *Printer) ticket(op uint16, name, media string) *Request {
	r := p.request(op).add(tagName, "requesting-user-name", user).add(tagName, "job-name", name).add(tagMime, "document-format", format)
	return r.jobGroup().integer("copies", 1).add(tagKeyword, "media", media)
}

// Validate checks a job's ticket. It does not print.
func (p *Printer) Validate(ctx context.Context, name, media string) error {
	_, err := check(p.do(ctx, p.ticket(ValidateJob, name, media), nil, nil))
	return err
}

// Print sends a job, part by part, and returns its number. It is never repeated. sent hears how many bytes of it went out.
// The printer may give a number together with an error, for example when the job was canceled.
func (p *Printer) Print(ctx context.Context, name, media string, job [][]byte, sent func(int64)) (int, error) {
	r, err := check(p.do(ctx, p.ticket(PrintJob, name, media), job, sent))
	n, e := strconv.Atoi(r.First("job-id"))
	if err != nil {
		return n, err
	}
	if e != nil {
		return 0, errors.New("the printer gave no job number")
	}
	return n, nil
}

// JobInfo is a job that the printer has not finished.
type JobInfo struct {
	ID      int      `json:"id"`
	Name    string   `json:"name"`
	User    string   `json:"user"`
	State   string   `json:"state"`
	Reasons []string `json:"reasons"`
	Pages   int      `json:"pages"` // printed; -1: not told
}

// Jobs lists the jobs that the printer has not finished, from everyone.
func (p *Printer) Jobs(ctx context.Context) ([]JobInfo, error) {
	r, err := check(p.do(ctx, p.request(GetJobs).add(tagName, "requesting-user-name", user).add(tagKeyword, "which-jobs", "not-completed").
		add(tagKeyword, "requested-attributes", "job-id", "job-name", "job-originating-user-name", "job-state", "job-state-reasons", "job-impressions-completed"), nil, nil))
	if err != nil {
		return nil, err
	}
	out := []JobInfo{}
	for _, j := range r.Jobs {
		n, err := strconv.Atoi(first(j, "job-id"))
		if err != nil {
			continue
		}
		info := JobInfo{ID: n, Name: first(j, "job-name"), User: first(j, "job-originating-user-name"), State: state(j, "job-state"), Reasons: []string{}, Pages: pagesOf(j)}
		for _, r := range j["job-state-reasons"] {
			if r != "none" {
				info.Reasons = append(info.Reasons, r)
			}
		}
		out = append(out, info)
	}
	return out, nil
}

func pagesOf(attr map[string][]string) int {
	if n, err := strconv.Atoi(first(attr, "job-impressions-completed")); err == nil {
		return n
	}
	return -1
}

// Cancel a job. An error of type Refused means that the printer did not do it, for example because the job has ended.
func (p *Printer) Cancel(ctx context.Context, n int) error {
	_, err := check(p.do(ctx, p.request(CancelJob).integer("job-id", n).add(tagName, "requesting-user-name", user), nil, nil))
	return err
}

// Job reads the state of a job, and how many pages it has printed (-1: not said).
func (p *Printer) Job(ctx context.Context, n int) (state string, reasons []string, pages int, err error) {
	r, err := check(p.do(ctx, p.request(GetJobAttributes).integer("job-id", n).add(tagName, "requesting-user-name", user).
		add(tagKeyword, "requested-attributes", "job-id", "job-state", "job-state-reasons", "job-impressions-completed"), nil, nil))
	if err != nil {
		return "", nil, -1, err
	}
	if state = r.State("job-state"); state == "" {
		return "", nil, -1, errors.New("the printer did not say the state of the job")
	}
	return state, r.Attr["job-state-reasons"], pagesOf(r.Attr), nil
}
