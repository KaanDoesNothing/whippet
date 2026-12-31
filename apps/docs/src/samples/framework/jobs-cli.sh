whippet jobs work --workers 4 --queue mail,default   # run workers in their own process
whippet jobs list                                     # counts, then running, waiting and failed jobs
whippet jobs failed                                   # failed jobs with their last error
whippet jobs retry 4f9c2b1e-...                       # queue one failed job again, with fresh attempts
whippet jobs retry --all
whippet jobs flush --all                              # delete failed jobs
