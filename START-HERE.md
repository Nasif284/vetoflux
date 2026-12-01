# Day 0 · start here (WSL 2 Ubuntu terminal)

Everything below runs in Ubuntu, never in PowerShell, and the repo lives in `~/code`.

```bash
# 1. Put this folder in place (it was unzipped from Windows Downloads)
mkdir -p ~/code
cp -r /mnt/c/Users/<windows-user>/Downloads/vetoflux-starter ~/code/vetoflux
cd ~/code/vetoflux

# 2. Install and check every tool (asks for your Ubuntu password for apt)
bash scripts/setup-wsl.sh

# 3. Your accounts (only you can do these)
git config --global user.name  "Muhammad Nasif"
git config --global user.email "<your GitHub email>"
ssh-keygen -t ed25519 -C "<your GitHub email>"
gh auth login                 # GitHub.com → SSH → upload the new key → browser
claude                        # sign in once, then /exit
claude doctor

# 4. Docker Desktop (Windows): Settings → Resources → WSL integration → Ubuntu on
docker run --rm hello-world

# 5. Make it a repo and push
chmod +x .claude/hooks/*.sh scripts/*.sh
git init -b main
git add -A && git commit -m "chore: claude code kit, plan docs and setup"
gh repo create vetoflux --private --source=. --push

# 6. Protect main (needs GitHub Pro, free with the Student Pack, for private repos)
gh api -X PUT repos/{owner}/vetoflux/branches/main/protection --input - <<'JSON'
{"required_status_checks":null,"enforce_admins":false,
 "required_pull_request_reviews":{"required_approving_review_count":0},
 "restrictions":null,"allow_force_pushes":false,"allow_deletions":false}
JSON

# 7. First session: check the guard hooks work
git switch -c chore/monorepo-skeleton
claude
#   > /config → Output style → Learning
#   > /hooks and /agents to see what loaded
#   > try: "read .env"  → should be blocked by bash-guard / protect-files
```

Then fill in `docs/learning/2026-12-01.md` and stop. Day 1 starts from `docs/tasks/CURRENT.md`.
