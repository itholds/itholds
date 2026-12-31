"""Exercise the interactive reviewer on a real pseudo-terminal (Linux CI)."""
import os
import pty
import re
import select
import subprocess
import sys

token, decision = sys.argv[1:3]
master, slave = pty.openpty()
with subprocess.Popen(sys.argv[3:], stdin=slave, stdout=slave, stderr=slave) as child:
    os.close(slave)
    output = b""
    try:
        while select.select([master], [], [], 5)[0]:
            try:
                chunk = os.read(master, 65536)
            except OSError:
                break
            if not chunk:
                break
            output += chunk
            if token and b"Paste proposal token:" in output:
                os.write(master, token.encode() + b"\r")
                token = ""
            match = re.search(rb"Type ([a-f0-9]+) to apply, anything else to reject:", output)
            if decision and match:
                os.write(master, (match[1] if decision == "yes" else b"no") + b"\r")
                decision = ""
        print(output.decode())
        sys.exit(child.wait(timeout=1))
    finally:
        os.close(master)
        if child.poll() is None:
            child.kill()
