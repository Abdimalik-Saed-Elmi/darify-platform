"""For deploy/prove-fresh-install.sh only: the two things outside a server that its install leans on, played on this machine.

  python3 prove-listeners.py <folder>

A watching service on 127.0.0.1:9100, which adds a line to <folder>/pings at every call, and a mail server on
127.0.0.1:465 (TLS, <folder>/cert.pem), which writes the last message's subject to <folder>/subject. Nothing is sent on.
"""
import email
import email.policy
import http.server
import os
import socketserver
import ssl
import sys
import threading

folder = sys.argv[1]


class Watch(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        with open(os.path.join(folder, "pings"), "a") as f:
            f.write(self.path + "\n")
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):
        pass


class Mail(socketserver.StreamRequestHandler):
    def say(self, text):
        self.wfile.write(text.encode() + b"\r\n")

    def handle(self):
        self.say("220 mail")
        while line := self.rfile.readline():
            word = line[:4].upper()
            if word == b"EHLO":
                self.say("250-mail\r\n250 AUTH PLAIN")
            elif word == b"AUTH":
                self.say("235 ok")
            elif word == b"DATA":
                self.say("354 go on")
                text = b""
                while (line := self.rfile.readline()) not in (b".\r\n", b""):
                    text += line
                subject = email.message_from_bytes(text, policy=email.policy.default)["subject"]
                with open(os.path.join(folder, "subject"), "w") as f:
                    f.write(subject)
                self.say("250 ok")
            elif word == b"QUIT":
                self.say("221 bye")
                return
            else:
                self.say("250 ok")


class MailServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def get_request(self):
        connection, address = self.socket.accept()
        return tls.wrap_socket(connection, server_side=True), address


tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
tls.load_cert_chain(os.path.join(folder, "cert.pem"))
threading.Thread(target=MailServer(("127.0.0.1", 465), Mail).serve_forever, daemon=True).start()
http.server.ThreadingHTTPServer(("127.0.0.1", 9100), Watch).serve_forever()
