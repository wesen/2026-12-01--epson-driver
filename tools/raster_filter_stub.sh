#!/bin/zsh
set -u

capture_root=${TMPDIR:-/private/tmp}/epson-raster-stub
job_id=${1:-unknown}
capture_dir="$capture_root/job-$job_id-$$"

/bin/mkdir -p "$capture_dir" || exit 1
/bin/chmod 0755 "$capture_dir"

{
  print -r -- "uid=$EUID"
  print -r -- "gid=$EGID"
  print -r -- "argc=$#"
  index=1
  for argument in "$@"; do
    print -r -- "argv[$index]=$argument"
    (( index += 1 ))
  done
} > "$capture_dir/metadata.txt"

/usr/bin/env > "$capture_dir/environment.txt"

if (( $# > 6 )) && [[ -r ${7} ]]; then
  /bin/cat -- "${7}" > "$capture_dir/input.raster"
else
  /bin/cat > "$capture_dir/input.raster"
fi
copy_status=$?
bytes=$(/usr/bin/stat -f %z "$capture_dir/input.raster" 2>/dev/null || print 0)
{
  print -r -- "bytes=$bytes"
  print -r -- "copy_status=$copy_status"
} > "$capture_dir/result.txt"

print -u2 -r -- "INFO: Epson raster shell stub saved $bytes bytes in $capture_dir"
exit $copy_status
