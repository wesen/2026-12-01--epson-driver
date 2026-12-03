package escpr

import "time"

// The printer's own nozzle check and head cleaning. The commands and their order are those of Epson's
// Mac program for the ET-8550 (nozzle check type 23, cleaning type 6), as in tools/epson_nozzle_check.py
// and tools/epson_clean_head.py.

func clock(t time.Time) []byte {
	return []byte{0, byte(t.Year() >> 8), byte(t.Year()), byte(t.Month()), byte(t.Day()), byte(t.Hour()), byte(t.Minute()), byte(min(t.Second(), 59))}
}

// NozzleCheck prints one pattern sheet from the rear feeder. It never cleans.
func NozzleCheck(t time.Time) []byte {
	return []byte(start + reset + reset +
		remote + remoteCmd("TI", clock(t)...) + remoteCmd("JS", 0, 0, 0, 0) + remoteCmd("PP", 0, 1, 0) + remoteCmd("NC", 0, 0) + leave +
		"\r\n\r\n" +
		remote + remoteCmd("VI", 0, 0) + remoteCmd("LD") + leave + "\x0c" +
		reset + reset + remote + remoteCmd("JE", 0) + leave)
}

// CleanHead cleans the print head once. This uses ink.
func CleanHead(t time.Time) []byte {
	return []byte(start + reset + reset + remote + remoteCmd("TI", clock(t)...) + remoteCmd("CH", 0, 0) + leave)
}
