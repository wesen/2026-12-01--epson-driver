#!/usr/bin/env python3
"""Plan or create a new, unshared capture-only Epson queue; never overwrite one."""
import argparse
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--apply', action='store_true')
args = parser.parse_args()
command = ['lpadmin', '-p', 'ET8550_Research', '-E', '-v',
           'socket://127.0.0.1:19100/?waiteof=true',
           '-P', '/etc/cups/ppd/EPSON_ET_8550_Series.ppd',
           '-D', 'ET-8550 Capture Only', '-o', 'printer-is-shared=false',
           '-o', 'cupsSNMPSupplies=false', '-o', 'cupsIPPSupplies=false',
           '-o', 'printer-error-policy=stop-printer']
print(command)
if args.apply:
    check = subprocess.run(['lpstat', '-v'], capture_output=True, text=True, check=True)
    if check.stderr or not check.stdout:
        raise SystemExit('Cannot verify existing queues; no changes made.')
    if 'device for ET8550_Research:' in check.stdout:
        raise SystemExit('ET8550_Research already exists; refusing to overwrite it.')
    subprocess.run(command, check=True)
