whippet make page blog/[slug]                 # app/pages/blog/[slug].whip, with a params schema
whippet make component forms/user-card        # app/components/forms/UserCard.whip
whippet make live click-counter               # a live component with @server state and an action
whippet make api users/[id]                   # app/api/users/[id].ts, made with defineRoute
whippet make model post                       # app/models/post.ts, then: whippet make migration
whippet make factory post && whippet make seeder post
whippet make job welcome-email
whippet make listener send-welcome --event user-registered
whippet make:policy post                      # the same as whippet make policy post
whippet make page about --force               # replace a file that exists
whippet make list                             # every kind, with the ones modules add
