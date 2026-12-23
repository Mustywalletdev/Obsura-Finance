"""Runs a real shell and types one command into it at about 12 characters a second, pasting the last word."""
import fcntl, os, pty, random, select, sys, termios, time

rc, command = sys.argv[1:3]
pid, fd = pty.fork()
if pid == 0:
    os.execvp("bash", ["bash", "--noprofile", "--rcfile", rc, "-i"])
# The shell gets the size of the window it is shown in.
fcntl.ioctl(fd, termios.TIOCSWINSZ, fcntl.ioctl(0, termios.TIOCGWINSZ, b"\0" * 8))
typed, pasted = command.rsplit(" ", 1)
start, queue = time.time(), list(typed + " ") + [pasted, "\n"]
due = start + 1.5
while True:
    ready, _, _ = select.select([fd], [], [], 0.02)
    if ready:
        try:
            sys.stdout.buffer.write(os.read(fd, 4096))
            sys.stdout.flush()
        except OSError:
            break
    if queue and time.time() > due:
        key = queue.pop(0)
        os.write(fd, key.encode())
        due = time.time() + (0.5 if len(queue) < 3 else 0.07 + random.random() * 0.02)
