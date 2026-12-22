# Feedback form relay

`docs/src/feedback.html` is a static page, so it cannot send email itself. This small
service does: it issues an [ALTCHA](https://altcha.org) proof-of-work challenge, checks the
answer, and emails the message to `rhobuilder@rhovision.org` with the sender as `Reply-To`.
It has no npm dependencies, stores nothing and needs no account with a captcha provider.

Every studio, local or hosted, posts to the address in the page's `feedback-endpoint` meta
tag: `https://build.rholo.org/feedback-api`. Change the tag if the relay moves. Until the
relay runs, the form shows an error and offers the same message as a pre-filled email.

## Where it connects

```text
docs/src/feedback.html            <meta name="feedback-endpoint" content="https://build.rholo.org/feedback-api">
  -> nginx on build.rholo.org     location /feedback-api/         (step 4)
  -> deploy/feedback/server.mjs   127.0.0.1:3095                  (step 3)
  -> msmtp                        /etc/rhobuilder/feedback-msmtprc (step 2)
  -> rhobuilder@rhovision.org
```

No code change is needed when the relay is installed at that address.

## Install on the public host

1. Install `msmtp` and create the service user:

   ```sh
   sudo apt-get install msmtp
   sudo useradd --system --shell /usr/sbin/nologin rhobuilder-feedback
   ```

2. Create `/etc/rhobuilder/feedback-msmtprc` with the SMTP login of a mailbox that may send
   as `rhobuilder@rhovision.org`:

   ```text
   defaults
   auth on
   tls on
   tls_starttls off
   account default
   host SMTP_HOST
   port 465
   from rhobuilder@rhovision.org
   user SMTP_USER
   password SMTP_PASSWORD
   ```

   ```sh
   sudo chown rhobuilder-feedback: /etc/rhobuilder/feedback-msmtprc
   sudo chmod 600 /etc/rhobuilder/feedback-msmtprc
   ```

3. Start the service:

   ```sh
   sudo cp /opt/rhobuilder/deploy/feedback/rhobuilder-feedback.service /etc/systemd/system/
   sudo systemctl enable --now rhobuilder-feedback
   ```

4. Add this inside the existing `server { listen 443 … }` block, then
   `sudo nginx -t && sudo systemctl reload nginx`:

   ```nginx
   location /feedback-api/ {
     proxy_pass http://127.0.0.1:3095/;
     proxy_set_header X-Real-IP $remote_addr;
     client_max_body_size 64k;
   }
   ```

5. Check `https://build.rholo.org/feedback-api/healthz`, then send yourself a message.

## Settings

Optional, in `/etc/rhobuilder/feedback.env`:

| Variable | Default |
|---|---|
| `FEEDBACK_TO` | `rhobuilder@rhovision.org` |
| `FEEDBACK_FROM` | same as `FEEDBACK_TO` |
| `FEEDBACK_PORT` | `3095` (loopback only) |
| `FEEDBACK_SENDMAIL` | `/usr/sbin/sendmail -i`; the unit sets msmtp |

Limits: 5 messages an hour per address and 60 an hour in total. Each solved challenge sends
one message and expires after 20 minutes.
