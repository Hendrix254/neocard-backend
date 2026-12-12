// Database module for Neo Card™ Demo Backend

const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const config = require('../config');
const { generateApiKey } = require('../utils');

class Database {
  constructor() {
    this.db = null;
  }

  /**
   * Refuse to open the live demo DB while NODE_ENV=test.
   * Prevents accidental wipe of production/demo device identity by tests.
   */
  assertSafeDatabasePath(dbPath) {
    const base = path.basename(dbPath);
    const isTestEnv = process.env.NODE_ENV === 'test';
    const looksLikeLive = base === 'neocard.db';

    if (isTestEnv && looksLikeLive) {
      throw new Error(
        `Refusing to open live database "${dbPath}" while NODE_ENV=test. ` +
          'Set DB_PATH to an isolated test file (e.g. ./database/test_neocard.db).'
      );
    }
  }

  async connect() {
    const dbPath = path.resolve(config.getDatabasePath());
    this.assertSafeDatabasePath(dbPath);

    return new Promise((resolve, reject) => {
      this.db = new sqlite3.Database(dbPath, (err) => {
        if (err) {
          console.error('Database connection error:', err);
          reject(err);
        } else {
          this.dbPath = dbPath;
          console.log(`Connected to SQLite database at ${dbPath}`);
          // CREATE TABLE IF NOT EXISTS + INSERT OR IGNORE only — never deletes the DB file
          this.initializeTables().then(resolve).catch(reject);
        }
      });
    });
  }

  async initializeTables() {
    const createTables = `
      -- Scans table
      CREATE TABLE IF NOT EXISTS scans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scan_id TEXT UNIQUE NOT NULL,
        uid TEXT NOT NULL,
        campaign_id TEXT NOT NULL,
        timestamp DATETIME NOT NULL,
        checksum TEXT NOT NULL,
        verified BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Campaigns table
      CREATE TABLE IF NOT EXISTS campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Admin API keys table
      CREATE TABLE IF NOT EXISTS api_keys (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key_name TEXT NOT NULL,
        api_key TEXT UNIQUE NOT NULL,
        permissions TEXT DEFAULT 'admin',
        active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Anti-fraud tracking table
      CREATE TABLE IF NOT EXISTS fraud_tracking (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid TEXT NOT NULL,
        last_scan_time DATETIME,
        daily_scan_count INTEGER DEFAULT 0,
        last_reset_date DATE,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- AI Requests table
      CREATE TABLE IF NOT EXISTS ai_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id TEXT UNIQUE NOT NULL,
        tab_id INTEGER NOT NULL,
        request_data TEXT NOT NULL,
        ai_mode TEXT NOT NULL DEFAULT 'mock',
        status TEXT NOT NULL DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        processed_at DATETIME,
        FOREIGN KEY (tab_id) REFERENCES ai_tabs(id)
      );

      -- AI Responses table
      CREATE TABLE IF NOT EXISTS ai_responses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id TEXT NOT NULL,
        tab_id INTEGER NOT NULL,
        response_data TEXT NOT NULL,
        confidence_score REAL,
        risk_level TEXT,
        processing_time_ms INTEGER,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (request_id) REFERENCES ai_requests(request_id),
        FOREIGN KEY (tab_id) REFERENCES ai_tabs(id)
      );

      -- AI Proof Logs table
      CREATE TABLE IF NOT EXISTS ai_proof_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id TEXT NOT NULL,
        tab_id INTEGER NOT NULL,
        aei_checksum TEXT NOT NULL,
        proof_type TEXT NOT NULL DEFAULT 'ai_analysis',
        verification_status BOOLEAN DEFAULT 0,
        print_triggered BOOLEAN DEFAULT 0,
        proof_generated BOOLEAN DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (request_id) REFERENCES ai_requests(request_id),
        FOREIGN KEY (tab_id) REFERENCES ai_tabs(id)
      );

      -- AI Tabs reference table
      CREATE TABLE IF NOT EXISTS ai_tabs (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        response_type TEXT NOT NULL,
        requires_aei BOOLEAN DEFAULT 1,
        has_print_trigger BOOLEAN DEFAULT 0,
        has_proof_trigger BOOLEAN DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Care Roles reference table
      CREATE TABLE IF NOT EXISTS care_roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        role_code TEXT UNIQUE NOT NULL,
        role_name TEXT NOT NULL,
        role_name_nl TEXT,
        description TEXT,
        active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Users table (NeoCard User Dashboard)
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        phone TEXT,
        role_id INTEGER,
        neocard_uid TEXT,
        active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        synced_to_neocare BOOLEAN DEFAULT 0,
        last_sync_at DATETIME,
        FOREIGN KEY (role_id) REFERENCES care_roles(id)
      );

      -- Hardware devices table
      CREATE TABLE IF NOT EXISTS hardware_devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id TEXT UNIQUE NOT NULL,
        device_type TEXT NOT NULL,
        device_name TEXT NOT NULL,
        serial_number TEXT,
        firmware_version TEXT,
        api_key TEXT UNIQUE,
        last_seen DATETIME,
        status TEXT DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Hardware mappings table (links users to hardware)
      CREATE TABLE IF NOT EXISTS hardware_mappings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        assigned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        unassigned_at DATETIME,
        active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(user_id),
        FOREIGN KEY (device_id) REFERENCES hardware_devices(device_id)
      );

      -- Fingerprint enrollments table
      CREATE TABLE IF NOT EXISTS fingerprint_enrollments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        enrollment_id TEXT UNIQUE NOT NULL,
        user_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        fingerprint_slot INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        enrolled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_verified_at DATETIME,
        verification_count INTEGER DEFAULT 0,
        created_by TEXT,
        notes TEXT,
        FOREIGN KEY (user_id) REFERENCES users(user_id),
        FOREIGN KEY (device_id) REFERENCES hardware_devices(device_id)
      );

      -- Fingerprint verification attempt logs (Stage 3)
      CREATE TABLE IF NOT EXISTS verification_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        verification_id TEXT UNIQUE NOT NULL,
        device_id TEXT NOT NULL,
        user_id TEXT,
        fingerprint_slot INTEGER,
        confidence INTEGER,
        result TEXT NOT NULL,
        verified_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (device_id) REFERENCES hardware_devices(device_id),
        FOREIGN KEY (user_id) REFERENCES users(user_id)
      );

      -- NeoCard terminal transactions (Stage 4 — system of record)
      CREATE TABLE IF NOT EXISTS neocard_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id TEXT UNIQUE NOT NULL,
        transaction_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'SUCCESS',
        device_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        verification_id TEXT,
        fingerprint_slot INTEGER,
        verification_method TEXT NOT NULL DEFAULT 'FINGERPRINT',
        metadata TEXT,
        occurred_at DATETIME,
        verified_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (device_id) REFERENCES hardware_devices(device_id),
        FOREIGN KEY (user_id) REFERENCES users(user_id)
      );

      -- Sync logs table (NeoCard → NeoCare synchronization)
      CREATE TABLE IF NOT EXISTS sync_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sync_type TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        sync_status TEXT NOT NULL,
        sync_data TEXT,
        error_message TEXT,
        synced_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (entity_id) REFERENCES users(user_id)
      );

      -- Clients table (for NeoCare Dashboard)
      CREATE TABLE IF NOT EXISTS clients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id TEXT UNIQUE NOT NULL,
        first_name TEXT NOT NULL,
        last_name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        address TEXT,
        date_of_birth DATE,
        active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Client assignments (links care workers to clients)
      CREATE TABLE IF NOT EXISTS client_assignments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        client_id TEXT NOT NULL,
        assigned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        unassigned_at DATETIME,
        active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(user_id),
        FOREIGN KEY (client_id) REFERENCES clients(client_id)
      );

      -- NeoCare AI Proof Events table (for all AI operations)
      CREATE TABLE IF NOT EXISTS neocare_proof_events (
        id TEXT PRIMARY KEY,
        tab_id INTEGER NOT NULL,
        action TEXT NOT NULL,
        user_uid TEXT NOT NULL,
        session_id TEXT,
        input_json TEXT NOT NULL,
        output_json TEXT NOT NULL,
        hash TEXT UNIQUE NOT NULL,
        audit_status TEXT DEFAULT 'RECORDED',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- NeoCare Certificates table (for Tab 4)
      CREATE TABLE IF NOT EXISTS neocare_certificates (
        id TEXT PRIMARY KEY,
        certificate_type TEXT NOT NULL,
        user_uid TEXT NOT NULL,
        session_id TEXT,
        subject_id TEXT,
        procedure_code TEXT,
        status TEXT DEFAULT 'CERTIFIED',
        payload_json TEXT NOT NULL,
        proof_hash TEXT UNIQUE NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- NeoCare AI Video Assets table (for Tab 6)
      CREATE TABLE IF NOT EXISTS neocare_ai_video_assets (
        id TEXT PRIMARY KEY,
        procedure_code TEXT NOT NULL,
        title TEXT NOT NULL,
        duration_sec INTEGER,
        ref TEXT NOT NULL,
        language TEXT,
        context TEXT,
        priority INTEGER DEFAULT 0,
        risk_tags TEXT,
        tags TEXT,
        is_active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Sponsor Blocks table (for Tab 3)
      CREATE TABLE IF NOT EXISTS sponsor_blocks (
        id TEXT PRIMARY KEY,
        status TEXT DEFAULT 'NOT_SOLD',
        starts_at DATETIME,
        ends_at DATETIME,
        sponsor_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Episode Gates table (for Tab 3)
      CREATE TABLE IF NOT EXISTS episode_gates (
        episode_id TEXT PRIMARY KEY,
        is_unlocked BOOLEAN DEFAULT 0,
        unlock_until DATETIME,
        block_target INTEGER DEFAULT 10000,
        block_progress INTEGER DEFAULT 0,
        buffer_count INTEGER DEFAULT 0,
        last_block_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      -- Create indexes for better performance
      CREATE INDEX IF NOT EXISTS idx_scans_uid ON scans(uid);
      CREATE INDEX IF NOT EXISTS idx_scans_campaign ON scans(campaign_id);
      CREATE INDEX IF NOT EXISTS idx_scans_timestamp ON scans(timestamp);
      CREATE INDEX IF NOT EXISTS idx_fraud_uid ON fraud_tracking(uid);
      CREATE INDEX IF NOT EXISTS idx_ai_requests_tab_id ON ai_requests(tab_id);
      CREATE INDEX IF NOT EXISTS idx_ai_requests_status ON ai_requests(status);
      CREATE INDEX IF NOT EXISTS idx_ai_responses_request_id ON ai_responses(request_id);
      CREATE INDEX IF NOT EXISTS idx_ai_proof_logs_request_id ON ai_proof_logs(request_id);
      CREATE INDEX IF NOT EXISTS idx_ai_proof_logs_checksum ON ai_proof_logs(aei_checksum);
      CREATE INDEX IF NOT EXISTS idx_users_user_id ON users(user_id);
      CREATE INDEX IF NOT EXISTS idx_users_role_id ON users(role_id);
      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
      CREATE INDEX IF NOT EXISTS idx_users_neocard_uid ON users(neocard_uid);
      CREATE INDEX IF NOT EXISTS idx_hardware_mappings_user_id ON hardware_mappings(user_id);
      CREATE INDEX IF NOT EXISTS idx_hardware_mappings_device_id ON hardware_mappings(device_id);
      CREATE INDEX IF NOT EXISTS idx_fingerprint_user ON fingerprint_enrollments(user_id);
      CREATE INDEX IF NOT EXISTS idx_fingerprint_device ON fingerprint_enrollments(device_id);
      CREATE INDEX IF NOT EXISTS idx_fingerprint_slot ON fingerprint_enrollments(fingerprint_slot);
      CREATE INDEX IF NOT EXISTS idx_fingerprint_status ON fingerprint_enrollments(status);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_device_slot_unique ON fingerprint_enrollments(device_id, fingerprint_slot);
      CREATE INDEX IF NOT EXISTS idx_verification_logs_device ON verification_logs(device_id);
      CREATE INDEX IF NOT EXISTS idx_verification_logs_user ON verification_logs(user_id);
      CREATE INDEX IF NOT EXISTS idx_verification_logs_result ON verification_logs(result);
      CREATE INDEX IF NOT EXISTS idx_verification_logs_verified_at ON verification_logs(verified_at);
      CREATE INDEX IF NOT EXISTS idx_sync_logs_entity_id ON sync_logs(entity_id);
      CREATE INDEX IF NOT EXISTS idx_sync_logs_sync_type ON sync_logs(sync_type);
      CREATE INDEX IF NOT EXISTS idx_clients_client_id ON clients(client_id);
      CREATE INDEX IF NOT EXISTS idx_client_assignments_user_id ON client_assignments(user_id);
      CREATE INDEX IF NOT EXISTS idx_client_assignments_client_id ON client_assignments(client_id);
      CREATE INDEX IF NOT EXISTS idx_neocare_proof_events_user_uid ON neocare_proof_events(user_uid);
      CREATE INDEX IF NOT EXISTS idx_neocare_proof_events_tab_id ON neocare_proof_events(tab_id);
      CREATE INDEX IF NOT EXISTS idx_neocare_proof_events_hash ON neocare_proof_events(hash);
      CREATE INDEX IF NOT EXISTS idx_neocare_proof_events_created_at ON neocare_proof_events(created_at);
      CREATE INDEX IF NOT EXISTS idx_neocare_certificates_user_uid ON neocare_certificates(user_uid);
      CREATE INDEX IF NOT EXISTS idx_neocare_certificates_type ON neocare_certificates(certificate_type);
      CREATE INDEX IF NOT EXISTS idx_neocare_ai_video_assets_procedure ON neocare_ai_video_assets(procedure_code);
      CREATE INDEX IF NOT EXISTS idx_neocare_ai_video_assets_active ON neocare_ai_video_assets(is_active);
    `;

    return new Promise((resolve, reject) => {
      this.db.exec(createTables, (err) => {
        if (err) {
          console.error('Table creation error:', err);
          reject(err);
        } else {
          console.log('Database tables initialized');
          this.runMigrations()
            .then(() => this.seedInitialData())
            .then(resolve)
            .catch(reject);
        }
      });
    });
  }

  async runMigrations() {
    await this.addColumnIfMissing('hardware_devices', 'api_key', 'TEXT');
    await this.addColumnIfMissing('hardware_devices', 'last_seen', 'DATETIME');

    await this.execSql(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_hardware_devices_api_key
      ON hardware_devices(api_key)
    `);

    // Stage 3: verification attempt logs (existing DBs)
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS verification_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        verification_id TEXT UNIQUE NOT NULL,
        device_id TEXT NOT NULL,
        user_id TEXT,
        fingerprint_slot INTEGER,
        confidence INTEGER,
        result TEXT NOT NULL,
        verified_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (device_id) REFERENCES hardware_devices(device_id),
        FOREIGN KEY (user_id) REFERENCES users(user_id)
      )
    `);

    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_verification_logs_device ON verification_logs(device_id)
    `);
    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_verification_logs_user ON verification_logs(user_id)
    `);
    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_verification_logs_result ON verification_logs(result)
    `);
    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_verification_logs_verified_at ON verification_logs(verified_at)
    `);

    // Stage 4: NeoCard transactions (system of record)
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS neocard_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id TEXT UNIQUE NOT NULL,
        transaction_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'SUCCESS',
        device_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        verification_id TEXT,
        fingerprint_slot INTEGER,
        verification_method TEXT NOT NULL DEFAULT 'FINGERPRINT',
        metadata TEXT,
        occurred_at DATETIME,
        verified_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (device_id) REFERENCES hardware_devices(device_id),
        FOREIGN KEY (user_id) REFERENCES users(user_id)
      )
    `);
    await this.addColumnIfMissing('neocard_transactions', 'status', "TEXT DEFAULT 'SUCCESS'");
    await this.addColumnIfMissing('neocard_transactions', 'verification_method', "TEXT DEFAULT 'FINGERPRINT'");
    await this.addColumnIfMissing('neocard_transactions', 'metadata', 'TEXT');
    await this.addColumnIfMissing('neocard_transactions', 'verified_at', 'DATETIME');

    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_neocard_transactions_device ON neocard_transactions(device_id)
    `);
    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_neocard_transactions_user ON neocard_transactions(user_id)
    `);
    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_neocard_transactions_type ON neocard_transactions(transaction_type)
    `);
    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_neocard_transactions_status ON neocard_transactions(status)
    `);
    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_neocard_transactions_occurred ON neocard_transactions(occurred_at)
    `);

    // Device Security Module V1 — checkpoint and restriction live on the existing device row.
    await this.addColumnIfMissing('hardware_devices', 'last_valid_at', 'TEXT');
    await this.addColumnIfMissing('hardware_devices', 'security_status', "TEXT DEFAULT 'ACTIVE'");
    await this.addColumnIfMissing('hardware_devices', 'restriction_reason', 'TEXT');
    await this.addColumnIfMissing('hardware_devices', 'restricted_at', 'TEXT');

    await this.execSql(`
      CREATE TABLE IF NOT EXISTS device_unlock_tokens (
        token_id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'ISSUED',
        authorized_by TEXT NOT NULL,
        issued_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        FOREIGN KEY (device_id) REFERENCES hardware_devices(device_id)
      )
    `);
    await this.execSql(`
      CREATE INDEX IF NOT EXISTS idx_device_unlock_tokens_device
      ON device_unlock_tokens(device_id)
    `);

    await this.execSql(`
      CREATE TABLE IF NOT EXISTS campus_licenses (
        tenant_id TEXT PRIMARY KEY,
        school_name TEXT,
        license_status TEXT NOT NULL DEFAULT 'ACTIVE',
        seat_limit INTEGER NOT NULL,
        storage_quota_gb INTEGER,
        storage_used_gb INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT,
        renewed_at TEXT,
        suspended_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS campus_license_entitlements (
        tenant_id TEXT NOT NULL,
        product TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (tenant_id, product)
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS campus_license_seats (
        tenant_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        activated_at TEXT NOT NULL,
        PRIMARY KEY (tenant_id, user_id)
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS campus_license_devices (
        tenant_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        PRIMARY KEY (tenant_id, device_id)
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS analytics_events (
        event_id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        user_id TEXT,
        school_id TEXT,
        module TEXT NOT NULL,
        event_type TEXT NOT NULL,
        campaign_id TEXT,
        content_id TEXT,
        session_id TEXT,
        device_id TEXT,
        metadata_json TEXT,
        created_at TEXT NOT NULL
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS campus_backups (
        backup_id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        backup_type TEXT NOT NULL,
        status TEXT NOT NULL,
        size_bytes INTEGER,
        version INTEGER NOT NULL,
        repository_ref TEXT,
        checksum TEXT,
        created_at TEXT NOT NULL,
        error TEXT
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS student_storage (
        tenant_id TEXT NOT NULL,
        student_id TEXT NOT NULL,
        quota_bytes INTEGER NOT NULL,
        used_bytes INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (tenant_id, student_id)
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS template_versions (
        template_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        tenant_id TEXT NOT NULL,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        b2_file_id TEXT NOT NULL,
        b2_file_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (template_id, version)
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS template_deliveries (
        delivery_id TEXT PRIMARY KEY,
        template_id TEXT NOT NULL,
        tenant_id TEXT NOT NULL,
        device_id TEXT,
        version INTEGER NOT NULL,
        checksum TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS student_files (
        file_id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        student_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        repository_ref TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        module TEXT NOT NULL,
        use_case TEXT NOT NULL,
        provider_status TEXT NOT NULL,
        result TEXT,
        cost REAL,
        input_tokens INTEGER,
        output_tokens INTEGER,
        error TEXT,
        created_at TEXT NOT NULL
      )
    `);
    await this.addColumnIfMissing('ai_usage_logs', 'input_tokens', 'INTEGER');
    await this.addColumnIfMissing('ai_usage_logs', 'output_tokens', 'INTEGER');
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS app_lessons (
        lesson_id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        status TEXT NOT NULL,
        lesson_json TEXT NOT NULL,
        source TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    await this.addColumnIfMissing('users', 'pin_hash', 'TEXT');
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS smartbook_sessions (
        session_id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        device_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS homework_reviews (
        review_id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        teacher_id TEXT,
        usage_id TEXT,
        subject TEXT,
        lesson TEXT,
        submission TEXT,
        score TEXT NOT NULL,
        feedback TEXT NOT NULL,
        teacher_approved INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await this.execSql(`
      CREATE TABLE IF NOT EXISTS smartbook_events (
        tenant_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        lesson_id TEXT NOT NULL,
        lesson_version TEXT NOT NULL,
        type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        server_time TEXT NOT NULL,
        PRIMARY KEY (tenant_id, user_id, event_id)
      )
    `);

    await this.backfillDeviceApiKeys();
    console.log('Database migrations applied');
  }

  async addColumnIfMissing(table, column, type) {
    const columns = await this.allSql(`PRAGMA table_info(${table})`);
    const exists = columns.some((col) => col.name === column);

    if (!exists) {
      await this.execSql(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  }

  async backfillDeviceApiKeys() {
    const devices = await this.allSql(
      'SELECT device_id FROM hardware_devices WHERE api_key IS NULL'
    );

    for (const device of devices) {
      const apiKey = generateApiKey('kdvc');
      await this.runSql(
        'UPDATE hardware_devices SET api_key = ? WHERE device_id = ?',
        [apiKey, device.device_id]
      );
    }
  }

  execSql(sql) {
    return new Promise((resolve, reject) => {
      this.db.exec(sql, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  runSql(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function(err) {
        if (err) reject(err);
        else resolve({ changes: this.changes, lastID: this.lastID });
      });
    });
  }

  getSql(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  }

  allSql(sql, params = []) {
    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  async seedInitialData() {
    // Insert default API keys
    const insertApiKeys = `
      INSERT OR IGNORE INTO api_keys (key_name, api_key, permissions) VALUES
      ('Admin Demo Key', 'neocard_admin_demo_key_2024', 'admin'),
      ('Sponsor Demo Key', 'neocard_sponsor_demo_key_2024', 'sponsor');
    `;

    // Insert sample campaigns
    const insertCampaigns = `
      INSERT OR IGNORE INTO campaigns (campaign_id, name, description) VALUES
      ('DEMO01', 'Demo Campaign 1', 'Sample campaign for testing'),
      ('DEMO02', 'Demo Campaign 2', 'Another sample campaign');
    `;

    // Insert AI tabs reference data
    const insertAiTabs = `
      INSERT OR IGNORE INTO ai_tabs (id, name, description, response_type, requires_aei, has_print_trigger, has_proof_trigger) VALUES
      (1, 'Audit Dashboard', 'Audit and verification dashboard', 'audit_data', 1, 0, 0),
      (2, 'Sponsor Dashboard', 'Sponsor management and analytics', 'sponsor_data', 1, 0, 0),
      (3, 'User NeoCard', 'User card management and tracking', 'user_card_data', 1, 0, 0),
      (4, 'Sponsor NeoCard', 'Sponsor card management', 'sponsor_card_data', 1, 0, 0),
      (5, 'Analytics Dashboard', 'Analytics and reporting', 'analytics_data', 1, 0, 0),
      (6, 'Campaign Management', 'Campaign creation and management', 'campaign_data', 1, 0, 0),
      (7, 'User Management', 'User account and profile management', 'user_data', 1, 0, 0),
      (8, 'Payment Processing', 'Payment and transaction management', 'payment_data', 1, 0, 0),
      (9, 'Sponsor NeoCard Dashboard', 'Special dashboard with print/proof functionality', 'sponsor_neocard_data', 1, 1, 1),
      (10, 'Reports Dashboard', 'Reports and data export', 'reports_data', 1, 0, 0),
      (11, 'Settings Dashboard', 'System settings and configuration', 'settings_data', 1, 0, 0),
      (12, 'Notifications Dashboard', 'Notification management', 'notifications_data', 1, 0, 0),
      (13, 'System Monitoring', 'System health and monitoring', 'monitoring_data', 1, 0, 0);
    `;

    // Insert Care Roles reference data
    const insertCareRoles = `
      INSERT OR IGNORE INTO care_roles (role_code, role_name, role_name_nl, description) VALUES
      ('nurse', 'Nurse', 'Verpleegkundige', 'Registered nurse providing medical care'),
      ('caregiver', 'Caregiver', 'Verzorgende IG', 'Certified caregiver providing personal care'),
      ('helper', 'Helper', 'Homecare Assistant', 'Homecare assistant providing support services'),
      ('household_assistant', 'Household Assistant', 'Huishoudelijke Hulp', 'Household assistance and domestic support'),
      ('midwife', 'Midwife', 'Kraamzorg', 'Midwife providing maternity and postnatal care'),
      ('palliative_care', 'Palliative Care Worker', 'Palliatieve Zorg', 'Specialized palliative care provider'),
      ('homecare_nurse', 'Homecare Nurse', 'Thuiszorg', 'Homecare nurse providing medical services at home'),
      ('ambulance_crew', 'Ambulance Crew', 'Ambulance Personeel', 'Emergency medical services personnel'),
      ('funeral_team', 'Funeral / House-of-Honor Team', 'Uitvaartteam', 'Funeral and end-of-life services team'),
      ('care_farm_staff', 'Care Farm Staff', 'Zorgboerderij', 'Care farm staff providing therapeutic activities'),
      ('home_chef', 'Home Chef', 'Thuiskok', 'Home chef providing meal preparation services'),
      ('teacher', 'Teacher', 'Docent', 'School teacher'),
      ('student', 'Student', 'Leerling', 'School student');
    `;

    return new Promise((resolve, reject) => {
      this.db.exec(insertApiKeys + insertCampaigns + insertAiTabs + insertCareRoles, (err) => {
        if (err) {
          console.error('Data seeding error:', err);
          reject(err);
        } else {
          console.log('Initial data seeded');
          resolve();
        }
      });
    });
  }

  async insertScan(scanData) {
    const sql = `
      INSERT INTO scans (scan_id, uid, campaign_id, timestamp, checksum, verified)
      VALUES (?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        scanData.scan_id,
        scanData.uid,
        scanData.campaign_id,
        scanData.timestamp,
        scanData.checksum,
        scanData.verified
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID, changes: this.changes });
        }
      });
    });
  }

  async getScans(filters = {}) {
    let sql = 'SELECT * FROM scans WHERE 1=1';
    const params = [];

    if (filters.uid) {
      sql += ' AND uid = ?';
      params.push(filters.uid);
    }

    if (filters.campaign_id) {
      sql += ' AND campaign_id = ?';
      params.push(filters.campaign_id);
    }

    if (filters.start_date) {
      sql += ' AND timestamp >= ?';
      params.push(filters.start_date);
    }

    if (filters.end_date) {
      sql += ' AND timestamp <= ?';
      params.push(filters.end_date);
    }

    sql += ' ORDER BY timestamp DESC';

    if (filters.limit) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    if (filters.offset) {
      sql += ' OFFSET ?';
      params.push(filters.offset);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async getLastScanTime(uid) {
    const sql = 'SELECT timestamp FROM scans WHERE uid = ? ORDER BY timestamp DESC LIMIT 1';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [uid], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row ? row.timestamp : null);
        }
      });
    });
  }

  async getDailyScanCount(uid, date) {
    const sql = 'SELECT COUNT(*) as count FROM scans WHERE uid = ? AND DATE(timestamp) = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [uid, date], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row ? row.count : 0);
        }
      });
    });
  }

    async validateApiKey(apiKey) {
    const sql = 'SELECT * FROM api_keys WHERE api_key = ? AND active = 1';

    return new Promise((resolve, reject) => {
      this.db.get(sql, [apiKey], (err, row) => {
        if (err) {
          reject(err);
          return;
        }

        resolve(row || null);
      });
    });
  }

  async getStats() {
    const today = new Date().toISOString().split('T')[0];
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const queries = {
      totalScans: 'SELECT COUNT(*) as count FROM scans',
      todayScans: 'SELECT COUNT(*) as count FROM scans WHERE DATE(timestamp) = ?',
      yesterdayScans: 'SELECT COUNT(*) as count FROM scans WHERE DATE(timestamp) = ?',
      uniqueUids: 'SELECT COUNT(DISTINCT uid) as count FROM scans',
      lastScan: 'SELECT timestamp FROM scans ORDER BY timestamp DESC LIMIT 1'
    };

    const results = {};
    
    for (const [key, sql] of Object.entries(queries)) {
      try {
        const result = await new Promise((resolve, reject) => {
          const params = key.includes('today') ? [today] : key.includes('yesterday') ? [yesterday] : [];
          this.db.get(sql, params, (err, row) => {
            if (err) reject(err);
            else resolve(row);
          });
        });
        
        if (key === 'lastScan') {
          results[key] = result ? result.timestamp : null;
        } else {
          results[key] = result ? result.count : 0;
        }
      } catch (error) {
        console.error(`Error getting ${key}:`, error);
        results[key] = key === 'lastScan' ? null : 0;
      }
    }

    return results;
  }

  async countVerifiedScans() {
    const row = await this.getSql('SELECT COUNT(*) AS total FROM scans WHERE verified = 1');
    return row ? row.total : 0;
  }

  async countRepeatEngagement() {
    const row = await this.getSql(
      `SELECT COUNT(*) AS total FROM (
         SELECT uid, campaign_id FROM scans
         WHERE verified = 1
         GROUP BY uid, campaign_id
         HAVING COUNT(*) > 1
       )`
    );
    return row ? row.total : 0;
  }

  async insertAnalyticsEvent(event) {
    const result = await this.runSql(
      `INSERT OR IGNORE INTO analytics_events (
         event_id, tenant_id, user_id, school_id, module, event_type,
         campaign_id, content_id, session_id, device_id, metadata_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        event.event_id,
        event.tenant_id,
        event.user_id || null,
        event.school_id || null,
        event.module,
        event.event_type,
        event.campaign_id || null,
        event.content_id || null,
        event.session_id || null,
        event.device_id || null,
        event.metadata_json || null,
        event.created_at
      ]
    );
    return result.changes > 0;
  }

  async insertCampusBackup(backup) {
    await this.runSql(
      `INSERT INTO campus_backups (
         backup_id, tenant_id, backup_type, status, size_bytes, version,
         repository_ref, checksum, created_at, error
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        backup.backup_id, backup.tenant_id, backup.backup_type, backup.status,
        backup.size_bytes, backup.version, backup.repository_ref, backup.checksum,
        backup.created_at, backup.error || null
      ]
    );
  }

  async listCampusBackups(tenantId) {
    return this.allSql(
      'SELECT * FROM campus_backups WHERE tenant_id = ? ORDER BY created_at DESC',
      [tenantId]
    );
  }

  async getCampusBackup(backupId) {
    return this.getSql('SELECT * FROM campus_backups WHERE backup_id = ?', [backupId]);
  }

  async nextBackupVersion(tenantId) {
    const row = await this.getSql(
      'SELECT COALESCE(MAX(version), 0) AS version FROM campus_backups WHERE tenant_id = ?',
      [tenantId]
    );
    return (row ? row.version : 0) + 1;
  }

  async getStudentStorage(tenantId, studentId) {
    return this.getSql(
      'SELECT * FROM student_storage WHERE tenant_id = ? AND student_id = ?',
      [tenantId, studentId]
    );
  }

  async ensureStudentStorage(tenantId, studentId, quotaBytes) {
    await this.runSql(
      `INSERT OR IGNORE INTO student_storage (tenant_id, student_id, quota_bytes, used_bytes)
       VALUES (?, ?, ?, 0)`,
      [tenantId, studentId, quotaBytes]
    );
    return this.getStudentStorage(tenantId, studentId);
  }

  async nextTemplateVersion(templateId) {
    const row = await this.getSql(
      'SELECT COALESCE(MAX(version), 0) AS version FROM template_versions WHERE template_id = ?',
      [templateId]
    );
    return (row ? row.version : 0) + 1;
  }

  async insertTemplateVersion(version) {
    await this.runSql(
      `INSERT INTO template_versions (
         template_id, version, tenant_id, name, checksum, size_bytes, b2_file_id, b2_file_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        version.template_id, version.version, version.tenant_id, version.name,
        version.checksum, version.size_bytes, version.b2_file_id, version.b2_file_name, version.created_at
      ]
    );
  }

  async getTemplateVersion(templateId, version) {
    if (version) {
      return this.getSql(
        'SELECT * FROM template_versions WHERE template_id = ? AND version = ?',
        [templateId, version]
      );
    }
    return this.getSql(
      'SELECT * FROM template_versions WHERE template_id = ? ORDER BY version DESC LIMIT 1',
      [templateId]
    );
  }

  async insertTemplateDelivery(delivery) {
    await this.runSql(
      `INSERT INTO template_deliveries (
         delivery_id, template_id, tenant_id, device_id, version, checksum, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        delivery.delivery_id, delivery.template_id, delivery.tenant_id,
        delivery.device_id, delivery.version, delivery.checksum, delivery.created_at
      ]
    );
  }

  async insertStudentFile(file) {
    await this.runSql(
      `INSERT INTO student_files (
         file_id, tenant_id, student_id, filename, size_bytes, repository_ref, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [file.file_id, file.tenant_id, file.student_id, file.filename, file.size_bytes, file.repository_ref, file.created_at]
    );
  }

  async listStudentFiles(tenantId) {
    return this.allSql(
      'SELECT file_id, student_id, filename, size_bytes, created_at FROM student_files WHERE tenant_id = ? ORDER BY created_at DESC',
      [tenantId]
    );
  }

  async listAnalyticsEvents() {
    return this.allSql(
      'SELECT event_id, tenant_id, user_id, event_type, metadata_json, created_at FROM analytics_events'
    );
  }

  async setStudentUsage(tenantId, studentId, usedBytes) {
    await this.runSql(
      'UPDATE student_storage SET used_bytes = ? WHERE tenant_id = ? AND student_id = ?',
      [usedBytes, tenantId, studentId]
    );
  }

  async insertAiUsageLog(entry) {
    await this.runSql(
      `INSERT INTO ai_usage_logs (
         id, tenant_id, user_id, role, module, use_case, provider_status,
         result, cost, input_tokens, output_tokens, error, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id, entry.tenant_id, entry.user_id, entry.role, entry.module,
        entry.use_case, entry.provider_status, entry.result || null,
        entry.cost ?? null, entry.input_tokens ?? null, entry.output_tokens ?? null,
        entry.error || null, entry.created_at
      ]
    );
  }

  async listAiUsageLogs(tenantId) {
    return this.allSql(
      'SELECT * FROM ai_usage_logs WHERE tenant_id = ? ORDER BY created_at DESC',
      [tenantId]
    );
  }

  async insertAppLesson(lesson) {
    await this.runSql(
      `INSERT INTO app_lessons (
         lesson_id, tenant_id, user_id, role, status, lesson_json, source, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        lesson.lesson_id, lesson.tenant_id, lesson.user_id, lesson.role,
        lesson.status, lesson.lesson_json, lesson.source, lesson.created_at, lesson.updated_at
      ]
    );
  }

  async getAppLesson(lessonId) {
    return this.getSql('SELECT * FROM app_lessons WHERE lesson_id = ?', [lessonId]);
  }

  async setAppLessonStatus(lessonId, status, updatedAt, lessonJson) {
    if (lessonJson == null) {
      await this.runSql(
        'UPDATE app_lessons SET status = ?, updated_at = ? WHERE lesson_id = ?',
        [status, updatedAt, lessonId]
      );
      return;
    }
    await this.runSql(
      'UPDATE app_lessons SET status = ?, lesson_json = ?, updated_at = ? WHERE lesson_id = ?',
      [status, lessonJson, updatedAt, lessonId]
    );
  }

  async summarizeAnalyticsEvents(tenantId, from, to) {
    let sql = 'SELECT * FROM analytics_events WHERE tenant_id = ?';
    const params = [tenantId];
    if (from) {
      sql += ' AND created_at >= ?';
      params.push(from);
    }
    if (to) {
      sql += ' AND created_at <= ?';
      params.push(to);
    }
    return this.allSql(sql, params);
  }

  // AI-related database methods
  async insertAiRequest(requestData) {
    const sql = `
      INSERT INTO ai_requests (request_id, tab_id, request_data, ai_mode, status, processed_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        requestData.request_id,
        requestData.tab_id,
        requestData.request_data,
        requestData.ai_mode,
        requestData.status,
        requestData.processed_at
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID, changes: this.changes });
        }
      });
    });
  }

  async insertAiResponse(responseData) {
    const sql = `
      INSERT INTO ai_responses (request_id, tab_id, response_data, confidence_score, risk_level, processing_time_ms)
      VALUES (?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        responseData.request_id,
        responseData.tab_id,
        responseData.response_data,
        responseData.confidence_score,
        responseData.risk_level,
        responseData.processing_time_ms
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID, changes: this.changes });
        }
      });
    });
  }

  async insertAiProofLog(proofData) {
    const sql = `
      INSERT INTO ai_proof_logs (request_id, tab_id, aei_checksum, proof_type, verification_status, print_triggered, proof_generated)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        proofData.request_id,
        proofData.tab_id,
        proofData.aei_checksum,
        proofData.proof_type,
        proofData.verification_status,
        proofData.print_triggered,
        proofData.proof_generated
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID, changes: this.changes });
        }
      });
    });
  }

  async getAiTab(tabId) {
    const sql = 'SELECT * FROM ai_tabs WHERE id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [tabId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getAllAiTabs() {
    const sql = 'SELECT * FROM ai_tabs ORDER BY id';
    
    return new Promise((resolve, reject) => {
      this.db.all(sql, [], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async getAiRequest(requestId) {
    const sql = 'SELECT * FROM ai_requests WHERE request_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [requestId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getAiResponse(requestId) {
    const sql = 'SELECT * FROM ai_responses WHERE request_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [requestId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getAiProofLog(requestId) {
    const sql = 'SELECT * FROM ai_proof_logs WHERE request_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [requestId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getAiRequests(filters = {}) {
    let sql = 'SELECT ar.*, at.name as tab_name FROM ai_requests ar JOIN ai_tabs at ON ar.tab_id = at.id WHERE 1=1';
    const params = [];

    if (filters.tab_id) {
      sql += ' AND ar.tab_id = ?';
      params.push(filters.tab_id);
    }

    if (filters.status) {
      sql += ' AND ar.status = ?';
      params.push(filters.status);
    }

    if (filters.ai_mode) {
      sql += ' AND ar.ai_mode = ?';
      params.push(filters.ai_mode);
    }

    if (filters.start_date) {
      sql += ' AND DATE(ar.created_at) >= ?';
      params.push(filters.start_date);
    }

    if (filters.end_date) {
      sql += ' AND DATE(ar.created_at) <= ?';
      params.push(filters.end_date);
    }

    sql += ' ORDER BY ar.created_at DESC';

    if (filters.limit) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async updateAiRequestStatus(requestId, status, processedAt = null) {
    const sql = 'UPDATE ai_requests SET status = ?, processed_at = ? WHERE request_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.run(sql, [status, processedAt, requestId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  // ==================== USER MANAGEMENT METHODS ====================

  async createUser(userData) {
    const sql = `
      INSERT INTO users (user_id, email, first_name, last_name, phone, role_id, neocard_uid, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        userData.user_id,
        userData.email || null,
        userData.first_name,
        userData.last_name,
        userData.phone || null,
        userData.role_id || null,
        userData.neocard_uid || null,
        userData.active !== undefined ? userData.active : 1
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID, user_id: userData.user_id });
        }
      });
    });
  }

  async getUser(userId) {
    const sql = `
      SELECT u.*, cr.role_code, cr.role_name, cr.role_name_nl 
      FROM users u 
      LEFT JOIN care_roles cr ON u.role_id = cr.id 
      WHERE u.user_id = ?
    `;
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [userId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getUserByNeocardUid(uid) {
    const sql = `
      SELECT u.*, cr.role_code, cr.role_name, cr.role_name_nl
      FROM users u
      LEFT JOIN care_roles cr ON u.role_id = cr.id
      WHERE lower(u.neocard_uid) = lower(?)
    `;
    const rows = await new Promise((resolve, reject) => {
      this.db.all(sql, [String(uid).trim()], (err, result) => {
        if (err) reject(err);
        else resolve(result || []);
      });
    });
    if (rows.length !== 1) return rows.length === 0 ? null : rows;
    return rows[0];
  }

  async getUserByEmail(email) {
    const sql = `
      SELECT u.*, cr.role_code, cr.role_name, cr.role_name_nl 
      FROM users u 
      LEFT JOIN care_roles cr ON u.role_id = cr.id 
      WHERE u.email = ?
    `;
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [email], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getAllUsers(filters = {}) {
    let sql = `
      SELECT u.*, cr.role_code, cr.role_name, cr.role_name_nl 
      FROM users u 
      LEFT JOIN care_roles cr ON u.role_id = cr.id 
      WHERE 1=1
    `;
    const params = [];

    if (filters.role_id) {
      sql += ' AND u.role_id = ?';
      params.push(filters.role_id);
    }

    if (filters.active !== undefined) {
      sql += ' AND u.active = ?';
      params.push(filters.active ? 1 : 0);
    }

    if (filters.search) {
      sql += ' AND (u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?)';
      const searchTerm = `%${filters.search}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }

    sql += ' ORDER BY u.created_at DESC';

    if (filters.limit) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    if (filters.offset) {
      sql += ' OFFSET ?';
      params.push(filters.offset);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async updateUser(userId, userData) {
    const updates = [];
    const params = [];

    if (userData.email !== undefined) {
      updates.push('email = ?');
      params.push(userData.email);
    }
    if (userData.first_name !== undefined) {
      updates.push('first_name = ?');
      params.push(userData.first_name);
    }
    if (userData.last_name !== undefined) {
      updates.push('last_name = ?');
      params.push(userData.last_name);
    }
    if (userData.phone !== undefined) {
      updates.push('phone = ?');
      params.push(userData.phone);
    }
    if (userData.role_id !== undefined) {
      updates.push('role_id = ?');
      params.push(userData.role_id);
    }
    if (userData.neocard_uid !== undefined) {
      updates.push('neocard_uid = ?');
      params.push(userData.neocard_uid);
    }
    if (userData.active !== undefined) {
      updates.push('active = ?');
      params.push(userData.active ? 1 : 0);
    }

    updates.push('updated_at = CURRENT_TIMESTAMP');
    params.push(userId);

    const sql = `UPDATE users SET ${updates.join(', ')} WHERE user_id = ?`;

    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  async deleteUser(userId) {
    const sql = 'UPDATE users SET active = 0 WHERE user_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.run(sql, [userId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  // ==================== ROLE MANAGEMENT METHODS ====================

  async getAllRoles() {
    const sql = 'SELECT * FROM care_roles WHERE active = 1 ORDER BY role_name';
    
    return new Promise((resolve, reject) => {
      this.db.all(sql, [], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async getRole(roleId) {
    const sql = 'SELECT * FROM care_roles WHERE id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [roleId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getRoleByCode(roleCode) {
    const sql = 'SELECT * FROM care_roles WHERE role_code = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [roleCode], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async assignRoleToUser(userId, roleId) {
    const sql = 'UPDATE users SET role_id = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.run(sql, [roleId, userId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  // ==================== HARDWARE MANAGEMENT METHODS ====================

  async createHardwareDevice(deviceData) {
    const apiKey = deviceData.api_key || generateApiKey('kdvc');
    const sql = `
      INSERT INTO hardware_devices (
        device_id,
        device_type,
        device_name,
        serial_number,
        firmware_version,
        api_key,
        status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        deviceData.device_id,
        deviceData.device_type,
        deviceData.device_name,
        deviceData.serial_number || null,
        deviceData.firmware_version || null,
        apiKey,
        deviceData.status || 'active'
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({
            id: this.lastID,
            device_id: deviceData.device_id,
            api_key: apiKey
          });
        }
      });
    });
  }

  /**
   * Replace device API key for an existing device_id.
   * device_id stays stable; old key stops authenticating immediately.
   * Returns the new key once (caller must deliver it securely to the Pi).
   */
  async rotateHardwareDeviceApiKey(deviceId) {
    const device = await this.getHardwareDevice(deviceId);
    if (!device) {
      return null;
    }

    const apiKey = generateApiKey('kdvc');
    await this.runSql(
      'UPDATE hardware_devices SET api_key = ?, updated_at = CURRENT_TIMESTAMP WHERE device_id = ?',
      [apiKey, deviceId]
    );

    return {
      device_id: deviceId,
      api_key: apiKey
    };
  }

  async getHardwareDeviceByApiKey(apiKey) {
    const sql = `
      SELECT *
      FROM hardware_devices
      WHERE api_key = ?
        AND status = 'active'
    `;

    return new Promise((resolve, reject) => {
      this.db.get(sql, [apiKey], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async updateDeviceLastSeen(deviceId) {
    const sql = `
      UPDATE hardware_devices
      SET last_seen = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      WHERE device_id = ?
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [deviceId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  async getHardwareDevice(deviceId) {
    const sql = 'SELECT * FROM hardware_devices WHERE device_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [deviceId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getAllHardwareDevices(filters = {}) {
    let sql = 'SELECT * FROM hardware_devices WHERE 1=1';
    const params = [];

    if (filters.device_type) {
      sql += ' AND device_type = ?';
      params.push(filters.device_type);
    }

    if (filters.status) {
      sql += ' AND status = ?';
      params.push(filters.status);
    }

    sql += ' ORDER BY created_at DESC';

    if (filters.limit) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async assignHardwareToUser(userId, deviceId) {
    // First, unassign any existing active mappings for this device
    await this.unassignHardwareFromUser(null, deviceId);
    
    const sql = `
      INSERT INTO hardware_mappings (user_id, device_id, active)
      VALUES (?, ?, 1)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [userId, deviceId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID });
        }
      });
    });
  }

  async unassignHardwareFromUser(userId, deviceId) {
    let sql = 'UPDATE hardware_mappings SET active = 0, unassigned_at = CURRENT_TIMESTAMP WHERE active = 1';
    const params = [];

    if (userId) {
      sql += ' AND user_id = ?';
      params.push(userId);
    }

    if (deviceId) {
      sql += ' AND device_id = ?';
      params.push(deviceId);
    }

    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  async getUserHardware(userId) {
    const sql = `
      SELECT hm.*, hd.device_type, hd.device_name, hd.serial_number, hd.firmware_version, hd.status
      FROM hardware_mappings hm
      JOIN hardware_devices hd ON hm.device_id = hd.device_id
      WHERE hm.user_id = ? AND hm.active = 1
    `;
    
    return new Promise((resolve, reject) => {
      this.db.all(sql, [userId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async getHardwareUsers(deviceId) {
    const sql = `
      SELECT hm.*, u.user_id, u.first_name, u.last_name, u.email, cr.role_name
      FROM hardware_mappings hm
      JOIN users u ON hm.user_id = u.user_id
      LEFT JOIN care_roles cr ON u.role_id = cr.id
      WHERE hm.device_id = ? AND hm.active = 1
    `;
    
    return new Promise((resolve, reject) => {
      this.db.all(sql, [deviceId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async isHardwareAssignedToUser(userId, deviceId) {
    const sql = `
      SELECT *
      FROM hardware_mappings
      WHERE user_id = ?
        AND device_id = ?
        AND active = 1
    `;

    return new Promise((resolve, reject) => {
      this.db.get(sql, [userId, deviceId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(!!row);
        }
      });
    });
  }

  // ==================== FINGERPRINT ENROLLMENT METHODS ====================

  async createFingerprintEnrollment(enrollmentData) {
    const sql = `
      INSERT INTO fingerprint_enrollments (
        enrollment_id,
        user_id,
        device_id,
        fingerprint_slot,
        status,
        created_by,
        notes
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        enrollmentData.enrollment_id,
        enrollmentData.user_id,
        enrollmentData.device_id,
        enrollmentData.fingerprint_slot,
        enrollmentData.status || 'ACTIVE',
        enrollmentData.created_by || null,
        enrollmentData.notes || null
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({
            id: this.lastID,
            enrollment_id: enrollmentData.enrollment_id
          });
        }
      });
    });
  }

  async getFingerprintEnrollment(enrollmentId) {
    const sql = `
      SELECT *
      FROM fingerprint_enrollments
      WHERE enrollment_id = ?
    `;

    return new Promise((resolve, reject) => {
      this.db.get(sql, [enrollmentId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getFingerprintEnrollmentByUser(userId) {
    const sql = `
      SELECT *
      FROM fingerprint_enrollments
      WHERE user_id = ?
      ORDER BY enrolled_at DESC
    `;

    return new Promise((resolve, reject) => {
      this.db.all(sql, [userId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async getFingerprintEnrollmentByDeviceSlot(deviceId, fingerprintSlot) {
    const sql = `
      SELECT *
      FROM fingerprint_enrollments
      WHERE device_id = ?
        AND fingerprint_slot = ?
    `;

    return new Promise((resolve, reject) => {
      this.db.get(sql, [deviceId, fingerprintSlot], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async getAllFingerprintEnrollments(filters = {}) {
    let sql = `SELECT * FROM fingerprint_enrollments WHERE 1=1`;
    const params = [];

    if (filters.status) {
      sql += ` AND status = ?`;
      params.push(filters.status);
    }

    if (filters.device_id) {
      sql += ` AND device_id = ?`;
      params.push(filters.device_id);
    }

    sql += ` ORDER BY enrolled_at DESC`;

    if (filters.limit) {
      sql += ` LIMIT ?`;
      params.push(filters.limit);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async updateFingerprintEnrollment(enrollmentId, data) {
    const sql = `
      UPDATE fingerprint_enrollments
      SET
        status = ?,
        notes = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE enrollment_id = ?
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        data.status,
        data.notes || null,
        enrollmentId
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  async deactivateFingerprintEnrollment(enrollmentId) {
    const sql = `
      UPDATE fingerprint_enrollments
      SET
        status = 'INACTIVE',
        updated_at = CURRENT_TIMESTAMP
      WHERE enrollment_id = ?
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [enrollmentId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  async incrementVerificationCount(enrollmentId) {
    const sql = `
      UPDATE fingerprint_enrollments
      SET
        verification_count = verification_count + 1,
        last_verified_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE enrollment_id = ?
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [enrollmentId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  /**
   * Active enrollment for device+slot, joined with user (Stage 3 verify).
   */
  async getActiveEnrollmentWithUserByDeviceSlot(deviceId, fingerprintSlot) {
    const sql = `
      SELECT
        fe.*,
        u.first_name,
        u.last_name,
        u.email,
        u.neocard_uid,
        u.active AS user_active
      FROM fingerprint_enrollments fe
      JOIN users u ON u.user_id = fe.user_id
      WHERE fe.device_id = ?
        AND fe.fingerprint_slot = ?
        AND fe.status = 'ACTIVE'
    `;

    return new Promise((resolve, reject) => {
      this.db.get(sql, [deviceId, fingerprintSlot], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async createVerificationLog(logData) {
    const sql = `
      INSERT INTO verification_logs (
        verification_id,
        device_id,
        user_id,
        fingerprint_slot,
        confidence,
        result
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        logData.verification_id,
        logData.device_id,
        logData.user_id || null,
        logData.fingerprint_slot ?? null,
        logData.confidence ?? null,
        logData.result
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({
            id: this.lastID,
            verification_id: logData.verification_id
          });
        }
      });
    });
  }

  async getVerificationLogs(filters = {}) {
    let sql = `SELECT * FROM verification_logs WHERE 1=1`;
    const params = [];

    if (filters.device_id) {
      sql += ` AND device_id = ?`;
      params.push(filters.device_id);
    }

    if (filters.user_id) {
      sql += ` AND user_id = ?`;
      params.push(filters.user_id);
    }

    if (filters.result) {
      sql += ` AND result = ?`;
      params.push(filters.result);
    }

    sql += ` ORDER BY verified_at DESC`;

    if (filters.limit) {
      sql += ` LIMIT ?`;
      params.push(parseInt(filters.limit, 10));
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async createNeocardTransaction(tx) {
    const sql = `
      INSERT INTO neocard_transactions (
        transaction_id,
        transaction_type,
        status,
        device_id,
        user_id,
        verification_id,
        fingerprint_slot,
        verification_method,
        metadata,
        occurred_at,
        verified_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), COALESCE(?, CURRENT_TIMESTAMP))
    `;

    const metadata =
      typeof tx.metadata === 'string'
        ? tx.metadata
        : tx.metadata
          ? JSON.stringify(tx.metadata)
          : null;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        tx.transaction_id,
        tx.transaction_type,
        tx.status || 'SUCCESS',
        tx.device_id,
        tx.user_id,
        tx.verification_id || null,
        tx.fingerprint_slot ?? null,
        tx.verification_method || 'FINGERPRINT',
        metadata,
        tx.occurred_at || null,
        tx.verified_at || null
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({
            id: this.lastID,
            transaction_id: tx.transaction_id,
            transaction_type: tx.transaction_type,
            status: tx.status || 'SUCCESS',
            device_id: tx.device_id,
            user_id: tx.user_id,
            verification_id: tx.verification_id || null,
            fingerprint_slot: tx.fingerprint_slot ?? null,
            verification_method: tx.verification_method || 'FINGERPRINT',
            metadata,
            occurred_at: tx.occurred_at || null,
            verified_at: tx.verified_at || null
          });
        }
      });
    });
  }

  async getNeocardTransaction(transactionId) {
    return new Promise((resolve, reject) => {
      this.db.get(
        'SELECT * FROM neocard_transactions WHERE transaction_id = ?',
        [transactionId],
        (err, row) => {
          if (err) reject(err);
          else resolve(row);
        }
      );
    });
  }

  async getNeocardTransactions(filters = {}) {
    let sql = `SELECT * FROM neocard_transactions WHERE 1=1`;
    const params = [];

    if (filters.device_id) {
      sql += ` AND device_id = ?`;
      params.push(filters.device_id);
    }
    if (filters.user_id) {
      sql += ` AND user_id = ?`;
      params.push(filters.user_id);
    }
    if (filters.transaction_type) {
      sql += ` AND transaction_type = ?`;
      params.push(filters.transaction_type);
    }

    sql += ` ORDER BY created_at DESC`;

    if (filters.limit) {
      sql += ` LIMIT ?`;
      params.push(parseInt(filters.limit, 10));
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }

  // ==================== SYNC MANAGEMENT METHODS ====================

  async logSync(syncData) {
    const sql = `
      INSERT INTO sync_logs (sync_type, entity_type, entity_id, sync_status, sync_data, error_message)
      VALUES (?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        syncData.sync_type,
        syncData.entity_type,
        syncData.entity_id,
        syncData.sync_status,
        syncData.sync_data ? JSON.stringify(syncData.sync_data) : null,
        syncData.error_message || null
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID });
        }
      });
    });
  }

  async getSyncLogs(filters = {}) {
    let sql = 'SELECT * FROM sync_logs WHERE 1=1';
    const params = [];

    if (filters.entity_type) {
      sql += ' AND entity_type = ?';
      params.push(filters.entity_type);
    }

    if (filters.sync_status) {
      sql += ' AND sync_status = ?';
      params.push(filters.sync_status);
    }

    if (filters.entity_id) {
      sql += ' AND entity_id = ?';
      params.push(filters.entity_id);
    }

    sql += ' ORDER BY synced_at DESC';

    if (filters.limit) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async markUserSynced(userId, synced = true) {
    const sql = 'UPDATE users SET synced_to_neocare = ?, last_sync_at = CURRENT_TIMESTAMP WHERE user_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.run(sql, [synced ? 1 : 0, userId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  async getUnsyncedUsers() {
    const sql = `
      SELECT u.*, cr.role_code, cr.role_name, cr.role_name_nl 
      FROM users u 
      LEFT JOIN care_roles cr ON u.role_id = cr.id 
      WHERE u.synced_to_neocare = 0 AND u.active = 1
    `;
    
    return new Promise((resolve, reject) => {
      this.db.all(sql, [], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  // ==================== CLIENT MANAGEMENT METHODS ====================

  async createClient(clientData) {
    const sql = `
      INSERT INTO clients (client_id, first_name, last_name, email, phone, address, date_of_birth, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        clientData.client_id,
        clientData.first_name,
        clientData.last_name,
        clientData.email || null,
        clientData.phone || null,
        clientData.address || null,
        clientData.date_of_birth || null,
        clientData.active !== undefined ? clientData.active : 1
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID, client_id: clientData.client_id });
        }
      });
    });
  }

  async assignClientToUser(userId, clientId) {
    const sql = `
      INSERT INTO client_assignments (user_id, client_id, active)
      VALUES (?, ?, 1)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [userId, clientId], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: this.lastID });
        }
      });
    });
  }

  async getUserClients(userId) {
    const sql = `
      SELECT ca.*, c.client_id, c.first_name, c.last_name, c.email, c.phone, c.address
      FROM client_assignments ca
      JOIN clients c ON ca.client_id = c.client_id
      WHERE ca.user_id = ? AND ca.active = 1
    `;
    
    return new Promise((resolve, reject) => {
      this.db.all(sql, [userId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async getClientUsers(clientId) {
    const sql = `
      SELECT ca.*, u.user_id, u.first_name, u.last_name, u.email, cr.role_name
      FROM client_assignments ca
      JOIN users u ON ca.user_id = u.user_id
      LEFT JOIN care_roles cr ON u.role_id = cr.id
      WHERE ca.client_id = ? AND ca.active = 1
    `;
    
    return new Promise((resolve, reject) => {
      this.db.all(sql, [clientId], (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  // ==================== NEOCARE AI METHODS ====================

  async createProofEvent(eventData) {
    const sql = `
      INSERT INTO neocare_proof_events (id, tab_id, action, user_uid, session_id, input_json, output_json, hash, audit_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        eventData.id,
        eventData.tab_id,
        eventData.action,
        eventData.user_uid,
        eventData.session_id || null,
        JSON.stringify(eventData.input_json),
        JSON.stringify(eventData.output_json),
        eventData.hash,
        eventData.audit_status || 'RECORDED'
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: eventData.id });
        }
      });
    });
  }

  async getProofEvents(filters = {}) {
    let sql = 'SELECT * FROM neocare_proof_events WHERE 1=1';
    const params = [];

    if (filters.user_uid) {
      sql += ' AND user_uid = ?';
      params.push(filters.user_uid);
    }

    if (filters.tab_id) {
      sql += ' AND tab_id = ?';
      params.push(filters.tab_id);
    }

    if (filters.session_id) {
      sql += ' AND session_id = ?';
      params.push(filters.session_id);
    }

    if (filters.from) {
      sql += ' AND created_at >= ?';
      params.push(filters.from);
    }

    if (filters.to) {
      sql += ' AND created_at <= ?';
      params.push(filters.to);
    }

    sql += ' ORDER BY created_at DESC';

    if (filters.limit) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          const events = rows.map(row => ({
            ...row,
            input_json: JSON.parse(row.input_json),
            output_json: JSON.parse(row.output_json)
          }));
          resolve(events);
        }
      });
    });
  }

  async createCertificate(certData) {
    const sql = `
      INSERT INTO neocare_certificates (id, certificate_type, user_uid, session_id, subject_id, procedure_code, status, payload_json, proof_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        certData.id,
        certData.certificate_type,
        certData.user_uid,
        certData.session_id || null,
        certData.subject_id || null,
        certData.procedure_code || null,
        certData.status || 'CERTIFIED',
        JSON.stringify(certData.payload_json),
        certData.proof_hash
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: certData.id });
        }
      });
    });
  }

  async getCertificates(filters = {}) {
    let sql = 'SELECT * FROM neocare_certificates WHERE 1=1';
    const params = [];

    if (filters.user_uid) {
      sql += ' AND user_uid = ?';
      params.push(filters.user_uid);
    }

    if (filters.certificate_type) {
      sql += ' AND certificate_type = ?';
      params.push(filters.certificate_type);
    }

    if (filters.from) {
      sql += ' AND created_at >= ?';
      params.push(filters.from);
    }

    if (filters.to) {
      sql += ' AND created_at <= ?';
      params.push(filters.to);
    }

    sql += ' ORDER BY created_at DESC';

    if (filters.limit) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          const certs = rows.map(row => ({
            ...row,
            payload_json: JSON.parse(row.payload_json)
          }));
          resolve(certs);
        }
      });
    });
  }

  async createAiVideoAsset(assetData) {
    const sql = `
      INSERT INTO neocare_ai_video_assets (id, procedure_code, title, duration_sec, ref, language, context, priority, risk_tags, tags, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        assetData.id,
        assetData.procedure_code,
        assetData.title,
        assetData.duration_sec || null,
        assetData.ref,
        assetData.language || null,
        assetData.context || null,
        assetData.priority || 0,
        assetData.risk_tags ? JSON.stringify(assetData.risk_tags) : null,
        assetData.tags ? JSON.stringify(assetData.tags) : null,
        assetData.is_active !== undefined ? assetData.is_active : 1
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: assetData.id });
        }
      });
    });
  }

  async getAiVideoAssets(filters = {}) {
    let sql = 'SELECT * FROM neocare_ai_video_assets WHERE 1=1';
    const params = [];

    if (filters.procedure_code) {
      sql += ' AND procedure_code = ?';
      params.push(filters.procedure_code);
    }

    if (filters.is_active !== undefined) {
      sql += ' AND is_active = ?';
      params.push(filters.is_active ? 1 : 0);
    }

    if (filters.context) {
      sql += ' AND (context IS NULL OR context = ?)';
      params.push(filters.context);
    }

    sql += ' ORDER BY priority DESC, created_at DESC';

    if (filters.limit) {
      sql += ' LIMIT ?';
      params.push(filters.limit);
    }

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          const assets = rows.map(row => ({
            ...row,
            risk_tags: row.risk_tags ? JSON.parse(row.risk_tags) : [],
            tags: row.tags ? JSON.parse(row.tags) : []
          }));
          resolve(assets);
        }
      });
    });
  }

  async createSponsorBlock(blockData) {
    const sql = `
      INSERT INTO sponsor_blocks (id, status, starts_at, ends_at, sponsor_id)
      VALUES (?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        blockData.id,
        blockData.status || 'NOT_SOLD',
        blockData.starts_at || null,
        blockData.ends_at || null,
        blockData.sponsor_id || null
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ id: blockData.id });
        }
      });
    });
  }

  async getSponsorBlocks(filters = {}) {
    let sql = 'SELECT * FROM sponsor_blocks WHERE 1=1';
    const params = [];

    if (filters.status) {
      sql += ' AND status = ?';
      params.push(filters.status);
    }

    sql += ' ORDER BY created_at DESC';

    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }

  async createEpisodeGate(gateData) {
    const sql = `
      INSERT INTO episode_gates (episode_id, is_unlocked, unlock_until, block_target, block_progress, buffer_count, last_block_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    return new Promise((resolve, reject) => {
      this.db.run(sql, [
        gateData.episode_id,
        gateData.is_unlocked ? 1 : 0,
        gateData.unlock_until || null,
        gateData.block_target || 10000,
        gateData.block_progress || 0,
        gateData.buffer_count || 0,
        gateData.last_block_id || null
      ], function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ episode_id: gateData.episode_id });
        }
      });
    });
  }

  async getEpisodeGate(episodeId) {
    const sql = 'SELECT * FROM episode_gates WHERE episode_id = ?';
    
    return new Promise((resolve, reject) => {
      this.db.get(sql, [episodeId], (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  }

  async updateEpisodeGate(episodeId, updateData) {
    const updates = [];
    const params = [];

    if (updateData.is_unlocked !== undefined) {
      updates.push('is_unlocked = ?');
      params.push(updateData.is_unlocked ? 1 : 0);
    }

    if (updateData.unlock_until !== undefined) {
      updates.push('unlock_until = ?');
      params.push(updateData.unlock_until);
    }

    if (updateData.block_progress !== undefined) {
      updates.push('block_progress = ?');
      params.push(updateData.block_progress);
    }

    if (updateData.buffer_count !== undefined) {
      updates.push('buffer_count = ?');
      params.push(updateData.buffer_count);
    }

    if (updateData.last_block_id !== undefined) {
      updates.push('last_block_id = ?');
      params.push(updateData.last_block_id);
    }

    updates.push('updated_at = CURRENT_TIMESTAMP');
    params.push(episodeId);

    const sql = `UPDATE episode_gates SET ${updates.join(', ')} WHERE episode_id = ?`;

    return new Promise((resolve, reject) => {
      this.db.run(sql, params, function(err) {
        if (err) {
          reject(err);
        } else {
          resolve({ changes: this.changes });
        }
      });
    });
  }

  // ==================== DEVICE SECURITY MODULE ====================

  async markDeviceRestricted(deviceId, reason, restrictedAt) {
    return this.runSql(
      `UPDATE hardware_devices
       SET security_status = 'RESTRICTED',
           restriction_reason = ?,
           restricted_at = ?,
           updated_at = ?
       WHERE device_id = ?
         AND IFNULL(security_status, 'ACTIVE') != 'RESTRICTED'`,
      [reason, restrictedAt, restrictedAt, deviceId]
    );
  }

  async recordDeviceCheckpoint(deviceId, at) {
    return this.runSql(
      `UPDATE hardware_devices
       SET last_valid_at = ?,
           security_status = 'ACTIVE',
           restriction_reason = NULL,
           restricted_at = NULL,
           updated_at = ?
       WHERE device_id = ?
         AND IFNULL(security_status, 'ACTIVE') != 'RESTRICTED'`,
      [at, at, deviceId]
    );
  }

  async unlockDeviceSecurity(deviceId, at) {
    return this.runSql(
      `UPDATE hardware_devices
       SET last_valid_at = ?,
           security_status = 'ACTIVE',
           restriction_reason = NULL,
           restricted_at = NULL,
           updated_at = ?
       WHERE device_id = ?`,
      [at, at, deviceId]
    );
  }

  async supersedeDeviceUnlockTokens(deviceId) {
    return this.runSql(
      `UPDATE device_unlock_tokens
       SET status = 'SUPERSEDED'
       WHERE device_id = ? AND status = 'ISSUED'`,
      [deviceId]
    );
  }

  async createDeviceUnlockToken(token) {
    return this.runSql(
      `INSERT INTO device_unlock_tokens (
         token_id, device_id, token_hash, status, authorized_by, issued_at, expires_at
       ) VALUES (?, ?, ?, 'ISSUED', ?, ?, ?)`,
      [
        token.token_id,
        token.device_id,
        token.token_hash,
        token.authorized_by,
        token.issued_at,
        token.expires_at
      ]
    );
  }

  async getDeviceUnlockTokenByHash(tokenHash) {
    return this.getSql(
      'SELECT * FROM device_unlock_tokens WHERE token_hash = ?',
      [tokenHash]
    );
  }

  async markDeviceUnlockTokenUsed(tokenId, usedAt) {
    return this.runSql(
      `UPDATE device_unlock_tokens
       SET status = 'USED', used_at = ?
       WHERE token_id = ? AND status = 'ISSUED'`,
      [usedAt, tokenId]
    );
  }

  async markDeviceUnlockTokenExpired(tokenId) {
    return this.runSql(
      `UPDATE device_unlock_tokens
       SET status = 'EXPIRED'
       WHERE token_id = ? AND status = 'ISSUED'`,
      [tokenId]
    );
  }

  async getDeviceSecurityEvents(deviceId) {
    const rows = await this.allSql(
      `SELECT * FROM neocare_proof_events
       WHERE user_uid = ? AND action LIKE 'device_security.%'
       ORDER BY created_at ASC`,
      [deviceId]
    );

    return rows.map((row) => ({
      ...row,
      input_json: JSON.parse(row.input_json),
      output_json: JSON.parse(row.output_json)
    }));
  }

  async saveCampusLicense(license) {
    await this.runSql(
      `INSERT INTO campus_licenses (
         tenant_id, school_name, license_status, seat_limit, storage_quota_gb,
         storage_used_gb, expires_at, renewed_at, suspended_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(tenant_id) DO UPDATE SET
         school_name = excluded.school_name,
         license_status = excluded.license_status,
         seat_limit = excluded.seat_limit,
         storage_quota_gb = excluded.storage_quota_gb,
         storage_used_gb = excluded.storage_used_gb,
         expires_at = excluded.expires_at,
         renewed_at = excluded.renewed_at,
         suspended_at = excluded.suspended_at,
         updated_at = excluded.updated_at`,
      [
        license.tenant_id,
        license.school_name || null,
        license.license_status,
        license.seat_limit,
        license.storage_quota_gb ?? null,
        license.storage_used_gb || 0,
        license.expires_at || null,
        license.renewed_at || null,
        license.suspended_at || null,
        license.created_at,
        license.updated_at
      ]
    );
  }

  async getCampusLicense(tenantId) {
    return this.getSql('SELECT * FROM campus_licenses WHERE tenant_id = ?', [tenantId]);
  }

  async setCampusLicenseStatus(tenantId, status, fields) {
    return this.runSql(
      `UPDATE campus_licenses
       SET license_status = ?, expires_at = ?, renewed_at = ?, suspended_at = ?, updated_at = ?
       WHERE tenant_id = ?`,
      [status, fields.expires_at, fields.renewed_at, fields.suspended_at, fields.updated_at, tenantId]
    );
  }

  async replaceCampusEntitlements(tenantId, products) {
    await this.runSql('DELETE FROM campus_license_entitlements WHERE tenant_id = ?', [tenantId]);
    for (const product of products) {
      await this.runSql(
        'INSERT INTO campus_license_entitlements (tenant_id, product, enabled) VALUES (?, ?, 1)',
        [tenantId, product]
      );
    }
  }

  async listCampusEntitlements(tenantId) {
    return this.allSql(
      'SELECT product FROM campus_license_entitlements WHERE tenant_id = ? AND enabled = 1 ORDER BY product',
      [tenantId]
    );
  }

  async countCampusSeats(tenantId) {
    const row = await this.getSql(
      'SELECT COUNT(*) AS total FROM campus_license_seats WHERE tenant_id = ?',
      [tenantId]
    );
    return row ? row.total : 0;
  }

  async getCampusSeat(tenantId, userId) {
    return this.getSql(
      'SELECT * FROM campus_license_seats WHERE tenant_id = ? AND user_id = ?',
      [tenantId, userId]
    );
  }

  async insertCampusSeat(tenantId, userId, activatedAt) {
    return this.runSql(
      'INSERT INTO campus_license_seats (tenant_id, user_id, activated_at) VALUES (?, ?, ?)',
      [tenantId, userId, activatedAt]
    );
  }

  async replaceCampusDevices(tenantId, deviceIds) {
    await this.runSql('DELETE FROM campus_license_devices WHERE tenant_id = ?', [tenantId]);
    for (const deviceId of deviceIds) {
      await this.runSql(
        'INSERT INTO campus_license_devices (tenant_id, device_id) VALUES (?, ?)',
        [tenantId, deviceId]
      );
    }
  }

  async listTenantIdsForDevice(deviceId) {
    const rows = await this.allSql(
      'SELECT tenant_id FROM campus_license_devices WHERE device_id = ? ORDER BY tenant_id',
      [deviceId]
    );
    return rows.map((row) => row.tenant_id);
  }

  async campusDeviceBelongsToTenant(tenantId, deviceId) {
    const row = await this.getSql(
      'SELECT device_id FROM campus_license_devices WHERE tenant_id = ? AND device_id = ?',
      [tenantId, deviceId]
    );
    return Boolean(row);
  }

  async listCampusDevices(tenantId) {
    return this.allSql(
      'SELECT device_id FROM campus_license_devices WHERE tenant_id = ? ORDER BY device_id',
      [tenantId]
    );
  }

  async listCampusDeviceDetails(tenantId) {
    return this.allSql(
      `SELECT d.device_id, h.device_name, h.device_type, h.security_status, h.last_valid_at
       FROM campus_license_devices d
       LEFT JOIN hardware_devices h ON h.device_id = d.device_id
       WHERE d.tenant_id = ?
       ORDER BY d.device_id`,
      [tenantId]
    );
  }

  async listCampusSeats(tenantId) {
    return this.allSql(
      `SELECT s.user_id, s.activated_at,
              COALESCE(st.used_bytes, 0) AS used_bytes,
              st.quota_bytes AS quota_bytes
       FROM campus_license_seats s
       LEFT JOIN student_storage st
         ON st.tenant_id = s.tenant_id AND st.student_id = s.user_id
       WHERE s.tenant_id = ?
       ORDER BY s.activated_at`,
      [tenantId]
    );
  }

  async close() {
    return new Promise((resolve) => {
      if (this.db) {
        this.db.close((err) => {
          if (err) {
            console.error('Database close error:', err);
          } else {
            console.log('Database connection closed');
          }
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}

module.exports = new Database();
