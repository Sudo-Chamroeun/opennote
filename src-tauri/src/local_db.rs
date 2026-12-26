use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultLoadPayload {
    pub notes: Vec<Value>,
    pub folders: Vec<Value>,
    pub sync_meta: Option<Value>,
}

pub struct LocalVaultDb {
    conn: Mutex<Connection>,
    db_path: PathBuf,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl LocalVaultDb {
    pub fn open_in_dir(data_dir: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(data_dir)
            .map_err(|e| format!("Failed to create app data directory: {e}"))?;
        let db_path = data_dir.join("local_vault.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Failed to open SQLite database: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path,
        };
        db.init_schema()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|e| format!("Failed to open in-memory SQLite: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: PathBuf::from(":memory:"),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn data_dir_string(&self) -> String {
        self.db_path
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| self.db_path.to_string_lossy().to_string())
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA busy_timeout = 5000;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS vault_notes (
                scope_key TEXT NOT NULL,
                id TEXT NOT NULL,
                json TEXT NOT NULL,
                updated_at INTEGER NOT NULL DEFAULT 0,
                version INTEGER NOT NULL DEFAULT 1,
                deleted INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (scope_key, id)
            );

            CREATE INDEX IF NOT EXISTS idx_vault_notes_scope_updated
                ON vault_notes(scope_key, updated_at DESC);

            CREATE TABLE IF NOT EXISTS vault_folders (
                scope_key TEXT NOT NULL,
                id TEXT NOT NULL,
                json TEXT NOT NULL,
                updated_at INTEGER NOT NULL DEFAULT 0,
                version INTEGER NOT NULL DEFAULT 1,
                deleted INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (scope_key, id)
            );

            CREATE TABLE IF NOT EXISTS sync_meta (
                scope_key TEXT PRIMARY KEY,
                meta_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS app_kv (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            ",
        )
        .map_err(|e| format!("Failed to initialize SQLite schema: {e}"))?;
        Ok(())
    }

    pub fn load_vault(&self, scope_key: &str) -> Result<VaultLoadPayload, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;

        let mut note_stmt = conn
            .prepare("SELECT json FROM vault_notes WHERE scope_key = ?1 ORDER BY updated_at DESC")
            .map_err(|e| format!("Failed to prepare notes query: {e}"))?;
        let note_rows = note_stmt
            .query_map(params![scope_key], |row| row.get::<_, String>(0))
            .map_err(|e| format!("Failed to query notes: {e}"))?;
        let mut notes = Vec::new();
        for row in note_rows {
            if let Ok(raw) = row {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    notes.push(val);
                }
            }
        }

        let mut folder_stmt = conn
            .prepare("SELECT json FROM vault_folders WHERE scope_key = ?1 ORDER BY updated_at DESC")
            .map_err(|e| format!("Failed to prepare folders query: {e}"))?;
        let folder_rows = folder_stmt
            .query_map(params![scope_key], |row| row.get::<_, String>(0))
            .map_err(|e| format!("Failed to query folders: {e}"))?;
        let mut folders = Vec::new();
        for row in folder_rows {
            if let Ok(raw) = row {
                if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                    folders.push(val);
                }
            }
        }

        let meta_raw: Option<String> = conn
            .query_row(
                "SELECT meta_json FROM sync_meta WHERE scope_key = ?1",
                params![scope_key],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to read sync_meta: {e}"))?;

        let sync_meta = meta_raw.and_then(|s| serde_json::from_str::<Value>(&s).ok());

        Ok(VaultLoadPayload {
            notes,
            folders,
            sync_meta,
        })
    }

    pub fn save_batch(
        &self,
        scope_key: &str,
        notes: &[Value],
        folders: &[Value],
        sync_meta: &Value,
    ) -> Result<(), String> {
        let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to begin SQLite transaction: {e}"))?;

        tx.execute(
            "DELETE FROM vault_notes WHERE scope_key = ?1",
            params![scope_key],
        )
        .map_err(|e| format!("Failed to clear scope notes: {e}"))?;

        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO vault_notes (scope_key, id, json, updated_at, version, deleted)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                )
                .map_err(|e| format!("Failed to prepare note insert: {e}"))?;
            for item in notes {
                let id = item
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                if id.is_empty() {
                    continue;
                }
                let updated_at = item
                    .get("updatedAt")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let version = item
                    .get("version")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(1);
                let deleted = if item
                    .get("deleted")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
                {
                    1
                } else {
                    0
                };
                let json = serde_json::to_string(item)
                    .map_err(|e| format!("Failed to serialize note: {e}"))?;
                stmt.execute(params![scope_key, id, json, updated_at, version, deleted])
                    .map_err(|e| format!("Failed to insert note: {e}"))?;
            }
        }

        tx.execute(
            "DELETE FROM vault_folders WHERE scope_key = ?1",
            params![scope_key],
        )
        .map_err(|e| format!("Failed to clear scope folders: {e}"))?;

        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO vault_folders (scope_key, id, json, updated_at, version, deleted)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                )
                .map_err(|e| format!("Failed to prepare folder insert: {e}"))?;
            for item in folders {
                let id = item
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                if id.is_empty() {
                    continue;
                }
                let updated_at = item
                    .get("updatedAt")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                let version = item
                    .get("version")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(1);
                let deleted = if item
                    .get("deleted")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
                {
                    1
                } else {
                    0
                };
                let json = serde_json::to_string(item)
                    .map_err(|e| format!("Failed to serialize folder: {e}"))?;
                stmt.execute(params![scope_key, id, json, updated_at, version, deleted])
                    .map_err(|e| format!("Failed to insert folder: {e}"))?;
            }
        }

        let meta_json = serde_json::to_string(sync_meta)
            .map_err(|e| format!("Failed to serialize sync_meta: {e}"))?;
        tx.execute(
            "INSERT INTO sync_meta (scope_key, meta_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(scope_key) DO UPDATE SET
               meta_json = excluded.meta_json,
               updated_at = excluded.updated_at",
            params![scope_key, meta_json, now_ms()],
        )
        .map_err(|e| format!("Failed to upsert sync_meta: {e}"))?;

        tx.commit()
            .map_err(|e| format!("Failed to commit vault batch: {e}"))?;
        Ok(())
    }

    pub fn upsert_note(
        &self,
        scope_key: &str,
        note: &Value,
        sync_meta: &Value,
    ) -> Result<(), String> {
        let id = note
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Note is missing id".to_string())?;
        let updated_at = note.get("updatedAt").and_then(|v| v.as_i64()).unwrap_or(0);
        let version = note.get("version").and_then(|v| v.as_i64()).unwrap_or(1);
        let deleted = if note
            .get("deleted")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            1
        } else {
            0
        };
        let json =
            serde_json::to_string(note).map_err(|e| format!("Failed to serialize note: {e}"))?;
        let meta_json = serde_json::to_string(sync_meta)
            .map_err(|e| format!("Failed to serialize sync_meta: {e}"))?;

        let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to begin note upsert tx: {e}"))?;

        tx.execute(
            "INSERT INTO vault_notes (scope_key, id, json, updated_at, version, deleted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(scope_key, id) DO UPDATE SET
               json = excluded.json,
               updated_at = excluded.updated_at,
               version = excluded.version,
               deleted = excluded.deleted",
            params![scope_key, id, json, updated_at, version, deleted],
        )
        .map_err(|e| format!("Failed to upsert note: {e}"))?;

        tx.execute(
            "INSERT INTO sync_meta (scope_key, meta_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(scope_key) DO UPDATE SET
               meta_json = excluded.meta_json,
               updated_at = excluded.updated_at",
            params![scope_key, meta_json, now_ms()],
        )
        .map_err(|e| format!("Failed to update sync_meta: {e}"))?;

        tx.commit()
            .map_err(|e| format!("Failed to commit note upsert: {e}"))?;
        Ok(())
    }

    pub fn upsert_folder(
        &self,
        scope_key: &str,
        folder: &Value,
        sync_meta: &Value,
    ) -> Result<(), String> {
        let id = folder
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Folder is missing id".to_string())?;
        let updated_at = folder
            .get("updatedAt")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        let version = folder.get("version").and_then(|v| v.as_i64()).unwrap_or(1);
        let deleted = if folder
            .get("deleted")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            1
        } else {
            0
        };
        let json = serde_json::to_string(folder)
            .map_err(|e| format!("Failed to serialize folder: {e}"))?;
        let meta_json = serde_json::to_string(sync_meta)
            .map_err(|e| format!("Failed to serialize sync_meta: {e}"))?;

        let mut conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to begin folder upsert tx: {e}"))?;

        tx.execute(
            "INSERT INTO vault_folders (scope_key, id, json, updated_at, version, deleted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(scope_key, id) DO UPDATE SET
               json = excluded.json,
               updated_at = excluded.updated_at,
               version = excluded.version,
               deleted = excluded.deleted",
            params![scope_key, id, json, updated_at, version, deleted],
        )
        .map_err(|e| format!("Failed to upsert folder: {e}"))?;

        tx.execute(
            "INSERT INTO sync_meta (scope_key, meta_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(scope_key) DO UPDATE SET
               meta_json = excluded.meta_json,
               updated_at = excluded.updated_at",
            params![scope_key, meta_json, now_ms()],
        )
        .map_err(|e| format!("Failed to update sync_meta: {e}"))?;

        tx.commit()
            .map_err(|e| format!("Failed to commit folder upsert: {e}"))?;
        Ok(())
    }

    pub fn kv_get(&self, key: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT value FROM app_kv WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed to read app_kv: {e}"))
    }

    pub fn kv_set(&self, key: &str, value: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO app_kv (key, value, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at",
            params![key, value, now_ms()],
        )
        .map_err(|e| format!("Failed to write app_kv: {e}"))?;
        Ok(())
    }

    pub fn kv_delete(&self, key: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute("DELETE FROM app_kv WHERE key = ?1", params![key])
            .map_err(|e| format!("Failed to delete app_kv: {e}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn round_trips_notes_folders_sync_meta_and_kv_by_scope() {
        let db = LocalVaultDb::open_in_memory().expect("open in-memory db");

        let note1 = json!({
            "id": "note_1",
            "title": "Welcome",
            "content": "# Hello",
            "updatedAt": 1000,
            "version": 1
        });
        let folder1 = json!({
            "id": "fld_1",
            "name": "Projects",
            "updatedAt": 1000,
            "version": 1
        });
        let meta = json!({
            "cursor": 7,
            "dirtyNoteIds": [],
            "dirtyFolderIds": [],
            "lastSyncedAt": 2000
        });

        db.save_batch("scope_a", &[note1], &[folder1], &meta)
            .expect("save batch");

        let updated_note1 = json!({
            "id": "note_1",
            "title": "Welcome Updated",
            "content": "# Hello v2",
            "updatedAt": 2500,
            "version": 2
        });
        let meta2 = json!({
            "cursor": 8,
            "dirtyNoteIds": ["note_1"],
            "dirtyFolderIds": [],
            "lastSyncedAt": 2000
        });
        db.upsert_note("scope_a", &updated_note1, &meta2)
            .expect("upsert note");

        let loaded_a = db.load_vault("scope_a").expect("load scope_a");
        assert_eq!(loaded_a.notes.len(), 1);
        assert_eq!(loaded_a.notes[0]["title"], "Welcome Updated");
        assert_eq!(loaded_a.folders.len(), 1);
        assert_eq!(loaded_a.sync_meta.unwrap()["cursor"], 8);

        let loaded_b = db.load_vault("scope_b").expect("load scope_b");
        assert_eq!(loaded_b.notes.len(), 0);
        assert_eq!(loaded_b.folders.len(), 0);

        db.kv_set("server_url", "https://notes.example.com")
            .expect("kv set");
        assert_eq!(
            db.kv_get("server_url").expect("kv get"),
            Some("https://notes.example.com".to_string())
        );
        db.kv_delete("server_url").expect("kv delete");
        assert_eq!(db.kv_get("server_url").expect("kv get after delete"), None);
    }
}
