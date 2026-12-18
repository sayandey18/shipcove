"""Makes deliberately broken copies of a Shipcove package for the negative tests.

Usage: python3 -I tamper.py <kind> <package.zip> <out.zip>

Kinds:
  flip-byte          change one byte in the middle of the zip (the caller sends
                     the ORIGINAL sha256, so the whole-file checksum must fail)
  modified-file      change a file's contents but keep checksums.sha256 as is
  extra-file         add a file that checksums.sha256 does not list
  path-traversal     add an entry named wp-content/uploads/../../../evil.php
  outside-wp-content add an entry outside wp-content/ (and list it in checksums)
"""
import hashlib
import sys
import zipfile

kind, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]

if kind == "flip-byte":
    data = bytearray(open(src, "rb").read())
    mid = len(data) // 2
    data[mid] ^= 0xFF
    open(dst, "wb").write(bytes(data))
    sys.exit(0)

with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
    names = [i.filename for i in zin.infolist()]
    victim = next((n for n in names if n.startswith("wp-content/themes/") and n.endswith(".php")), None)
    checksums = zin.read("checksums.sha256").decode()
    for info in zin.infolist():
        data = zin.read(info.filename)
        if kind == "modified-file" and info.filename == victim:
            data = data + b"\n// tampered after packaging\n"
        if kind == "outside-wp-content" and info.filename == "checksums.sha256":
            data = (checksums + hashlib.sha256(b"<?php echo 'x';").hexdigest() + "  evil.php\n").encode()
        zout.writestr(info, data)
    if kind == "extra-file":
        zout.writestr("wp-content/themes/unlisted.php", b"<?php // not in checksums\n")
    if kind == "path-traversal":
        zout.writestr("wp-content/uploads/../../../evil.php", b"<?php echo 'pwned';")
    if kind == "outside-wp-content":
        zout.writestr("evil.php", b"<?php echo 'x';")
    if kind == "modified-file" and victim is None:
        sys.exit("no theme PHP file to modify")
