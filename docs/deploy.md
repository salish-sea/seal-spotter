# Setting it up on the internet

A push to `main` runs the tests and then deploys. Each half is skipped until its variable exists, so nothing goes public before you finish these steps.

**1. Photo storage.** In AWS, create the stack, then an access key for the user it makes:

```sh
aws cloudformation deploy --region us-west-2 --stack-name seal-spotter \
  --template-file infra/storage.yaml --capabilities CAPABILITY_IAM
```

**2. Reviewer sign-in.** In the Google Cloud console, create an OAuth client ID of type "Web application" with `https://sealspotter.net` as an authorised JavaScript origin. No client secret is needed.

**3. The service.**

```sh
fly apps create seal-spotter
fly volumes create seal_data --region sjc --size 1 --app seal-spotter
fly secrets set --app seal-spotter S3_BUCKET=… MEDIA_URL=… AWS_REGION=us-west-2 \
  AWS_ACCESS_KEY_ID=… AWS_SECRET_ACCESS_KEY=… GOOGLE_CLIENT_ID=… \
  REVIEWERS=first@example.org,second@example.org SESSION_KEY=$(openssl rand -hex 32)
fly certs add api.sealspotter.net --app seal-spotter
```

**4. GitHub.** In the repository's settings, under Pages, choose "GitHub Actions" as the source and `sealspotter.net` as the custom domain. Then, under Secrets and variables > Actions, add:

| | Name | Value |
| --- | --- | --- |
| Secret | `FLY_API_TOKEN` | from `fly tokens create deploy --app seal-spotter` |
| Variable | `FLY_APP` | `seal-spotter` |
| Variable | `API_URL` | `https://api.sealspotter.net` |

**5. DNS.** Point `sealspotter.net` at [GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site), and `api.sealspotter.net` where `fly certs add` says.

**6. The first catalog.** Import it on your computer with the storage settings from step 3, so the photos go to S3. Then put the database on the service's volume:

```sh
python tools/import_slides.py deck.pptx catalogs/shilshole.json
fly ssh console --app seal-spotter -C 'rm -f /data/sealspotter.db /data/sealspotter.db-wal /data/sealspotter.db-shm'
fly ssh sftp shell --app seal-spotter        # then: put data/sealspotter.db /data/sealspotter.db
fly machine restart --app seal-spotter
```

Only do this before the first upload: it replaces everything the service has recorded.

## Backups

After each review the service copies its database to `backups/` in the bucket, once under the day's date and once as `latest.db`. To restore, download a copy and follow the last three commands of step 6. An upload that nobody has reviewed yet may be missing from the copy; its photo is still in the bucket.
