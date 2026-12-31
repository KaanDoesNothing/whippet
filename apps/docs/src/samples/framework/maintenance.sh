whippet down --secret deploy-2026-12 --retry 60 --message "Back at 14:00."
# Every page, server route and action now answers 503 with Retry-After: 60.
# Open https://example.com/deploy-2026-12 once: a cookie lets you through for 12 hours.
whippet db migrate
whippet up
