# Every page as a shell, a 200.html fallback, and smooth navigation on.
WHIPPET_PUBLIC_API_BASE=https://api.example.com bunx whippet build --static --spa

# dist/public is the whole site: upload it to any static host.
bunx serve --single dist/public
