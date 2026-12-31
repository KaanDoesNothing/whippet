$ whippet console
whippet console: development. In scope: config, db, emit, enqueue, jobs, log, models, posts, root, runTask, storage, whippet.
whippet(development)> await db.posts.count()
3
whippet(development)> await enqueue(jobs.welcomeEmail, { id: 7 })
whippet(development)> await storage.get("visits")
41
whippet(development)> .exit

$ whippet console --env production            # refused
$ whippet console --env production --force    # when you really mean it
