# Configuration

Copy `.env.example` to `.env`, change what you need, then run `docker compose up -d`. Every value is optional.

| Setting | Default | Meaning |
|---|---|---|
| `GTM_REPOS_DIR` | `./repos` | Folder with your repositories, mounted at `/repos`. Searched four levels deep. |
| `GTM_REPOS_MODE` | `ro` | `ro` or `rw`. Read-only unless you want to restore into working files. |
| `GTM_RECOVERED_DIR` | `./recovered` | Folder for recovered files and backups, mounted at `/recovered`. |
| `GTM_PORT` | `8083` | Port on your computer. |
| `GTM_LISTEN_ADDRESS` | `127.0.0.1` | Address the port is published on. |
| `GTM_ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | Host names the server answers to. |
| `GTM_ALLOW_WORKTREE_RESTORE` | `false` | Allows restoring into working files. Also needs `GTM_REPOS_MODE=rw`. |
| `GTM_MAX_RECOVER_MB` | `256` | Largest single recovery. |
| `GTM_ALLOW_CLONE` | `true` | Allows cloning and fetching. |
| `GTM_TRUSTED_GIT_HOSTS` | empty | Private-network Git servers that may be used, as `host` or `host:port`, separated by commas. |
| `GTM_MAX_CLONE_MB` | `2048` | Largest clone download. |
| `GTM_MAX_UPLOAD_MB` | `512` | Largest bundle upload. |
| `GTM_UPSTREAM_PROXY` | empty | Outbound HTTP proxy for cloning. |
| `GTM_UID`, `GTM_GID` | `1000` | User that the server runs as and that owns recovered files. |
| `GTM_RATE_LIMIT_PER_10S` | `600` | Requests allowed in ten seconds. |
| `GTM_LOG` | `info` | `error`, `warn`, `info` or `debug`. |
| `TZ` | `UTC` | Time zone for the names of recovery folders. |

## Folders in the container

| Folder | Holds | Kept in |
|---|---|---|
| `/repos` | Your repositories | your own folder |
| `/data` | SQLite index, recovery log, clones and imported bundles | Docker volume `gittimemachine_data` |
| `/recovered` | Recovered files, and backups in `backups/` | your own folder |

## Linux

Set `GTM_UID` and `GTM_GID` to the output of `id -u` and `id -g`. Recovered files then belong to you, and the server can read repositories that only you can read.

## Private Git servers

Addresses on private networks are refused unless you list them:

```
GTM_TRUSTED_GIT_HOSTS=git.company.lan,git.lab.lan:8443
```

If the server uses its own certificate authority, mount the CA file and point `SSL_CERT_FILE` at it with a `docker-compose.override.yml`:

```yaml
services:
  app:
    environment:
      SSL_CERT_FILE: /etc/company-ca.pem
    volumes:
      - ./company-ca.pem:/etc/company-ca.pem:ro
```

That file replaces the public certificate list, so include the public certificates in it if you also clone from public servers.

## Opening it to other computers

Do not. There is no login, and anyone who can reach the page can read every repository. If you must, put it behind a proxy that asks for a password, and add the proxy's host name to `GTM_ALLOWED_HOSTS`.
