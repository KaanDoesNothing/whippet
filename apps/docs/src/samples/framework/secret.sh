# 32 random bytes, base64: put the result in WHIPPET_SECRET
bun -e 'console.log(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"))'
