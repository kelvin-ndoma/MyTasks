# Backups and restore

Client Desk stores data in two places, and **both** must be backed up:

1. **MongoDB**: every record, including users, sessions, audit log and tax rules.
2. **Private file storage**: receipts, certificates and eTIMS documents. This is the folder set in `STORAGE_LOCAL_DIR` (default `.data/uploads`). MongoDB holds only metadata such as the key, size and SHA-256.

The JSON export (**Settings → Export**) is a convenience copy of your records. It does not include files or auth data, so it is not a full backup.

## Database

```bash
# Backup (compressed archive). Keep it somewhere encrypted and private.
mongodump --uri="$MONGODB_URI" --archive="backups/clientdesk-$(date +%F).archive.gz" --gzip

# Restore into an empty database
mongorestore --uri="$MONGODB_URI" --archive="backups/clientdesk-YYYY-MM-DD.archive.gz" --gzip --drop
```

MongoDB Atlas also offers scheduled cloud backups (paid tiers); turn them on if you use Atlas.

## Files

```bash
tar czf "backups/uploads-$(date +%F).tgz" -C "${STORAGE_LOCAL_DIR:-.data/uploads}" .
```

Restore by extracting the archive into `STORAGE_LOCAL_DIR`. Keep the uploads copy from the same day as the database dump.

## Routine

- Back up at least weekly, and before every upgrade.
- **Test a restore** into a scratch database every few months. Confirm that invoices open and attachments download.
- `backups/` is git-ignored. Never commit backups or exports: they contain financial data.
