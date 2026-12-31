# One variable picks the transport in production. Pick one line:
export WHIPPET_EMAIL_TRANSPORT="smtp://apikey:s3cret@smtp.example.com:587"   # SMTP with STARTTLS
export WHIPPET_EMAIL_TRANSPORT="smtps://user:s3cret@smtp.example.com"        # SMTP over TLS (port 465)
export WHIPPET_EMAIL_TRANSPORT="smtp://localhost:1025"                       # a local catcher such as Mailpit
export WHIPPET_EMAIL_TRANSPORT="resend://re_123"
export WHIPPET_EMAIL_TRANSPORT="postmark://server-token"
export WHIPPET_EMAIL_TRANSPORT="sendgrid://SG.key"
export WHIPPET_EMAIL_TRANSPORT="mailgun://key@mg.example.com?region=eu"
# Amazon SES, through its SMTP interface:
export WHIPPET_EMAIL_TRANSPORT="smtp://SMTP_USER:SMTP_PASSWORD@email-smtp.eu-west-1.amazonaws.com:587"
