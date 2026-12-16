require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const { Pool } = require('pg');

const app = express();

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://frontend-gold-ten-70.vercel.app'
];

const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(origin => origin.trim()).filter(Boolean)
  : DEFAULT_ALLOWED_ORIGINS;

app.use(cors({
  origin(origin, callback) {
    // Allow non-browser clients like curl/Postman and configured browser origins.
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error(`CORS blocked origin: ${origin}`));
  },
  credentials: true
}));

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// REQUEST DUMP for login debugging
let __lastLoginDump = null;
app.use('/api/auth/login', (req, res, next) => {
  const dump = {
    ts: new Date().toISOString(),
    method: req.method,
    url: req.url,
    contentType: req.headers['content-type'],
    contentLength: req.headers['content-length'],
    body: req.body,
    bodyKeys: req.body ? Object.keys(req.body) : null,
    passwordValue: req.body ? req.body.password : null,
    usernameValue: req.body ? req.body.username : null,
    emailValue: req.body ? req.body.email : null,
    via: req.headers['via'] || 'none',
    forwarded: req.headers['forwarded'] || 'none',
    xForwardedFor: req.headers['x-forwarded-for'] || 'none'
  };
  console.log('[REQDUMP]', JSON.stringify(dump));
  __lastLoginDump = dump;
  next();
});

function isLocalDatabaseUrl(databaseUrl) {
  try {
    const { hostname } = new URL(databaseUrl);
    return ['localhost', '127.0.0.1', '::1'].includes(hostname);
  } catch (_) {
    return false;
  }
}

function shouldUseSsl(databaseUrl) {
  if (!databaseUrl) return false;
  if (databaseUrl.includes('sslmode=disable')) return false;
  if (isLocalDatabaseUrl(databaseUrl)) return false;
  return process.env.NODE_ENV === 'production' || databaseUrl.includes('sslmode=require');
}

function buildPoolConfig() {
  if (process.env.DATABASE_URL) {
    return {
      connectionString: process.env.DATABASE_URL,
      ssl: shouldUseSsl(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : false
    };
  }

  return {
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'hp_home_improvements'
  };
}

const pool = new Pool(buildPoolConfig());

pool.on('error', (err) => {
  console.error('Unexpected database pool error:', err);
});

const initDB = require('./db/init-db');
initDB(pool).catch(err => console.error('DB init failed:', err));

app.locals.pool = pool;

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT NOW()');
    res.json({
      status: 'OK',
      database: 'connected',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('Health check error:', err);
    res.status(500).json({
      status: 'ERROR',
      message: err.message,
      database: 'disconnected',
      timestamp: new Date().toISOString()
    });
  }
});

// VERSION FINGERPRINT
// AUTH SELF-TEST
// AUTH FILE DUMP
// LIVE MODULE PROBE
app.get('/__moduleprobe', (req, res) => {
  const pathMod = require('path');
  const authPath = pathMod.join(__dirname, 'routes', 'auth.js');
  // Force a FRESH read of the module from disk, bypassing any stale cache
  delete require.cache[require.resolve(authPath)];
  let freshResult = 'n/a';
  try {
    const factory = require(authPath);
    freshResult = typeof factory; // should be 'function'
  } catch (e) { freshResult = 'ERROR: ' + e.message; }
  // Check what's ACTUALLY loaded in the cache right now (the running process's view)
  const cached = require.cache[require.resolve(authPath)];
  res.json({
    version: 'moduleprobe-1',
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || 'unknown',
    uptimeSeconds: Math.round(process.uptime()),
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    cachedModuleExists: !!cached,
    cachedModuleTimestamp: cached ? cached.mtime : null,
    freshFactoryType: freshResult,
    nodeVersion: process.version
  });
});

app.get('/__authfile', (req, res) => {
  const fs = require('fs');
  const pathMod = require('path');
  const file = pathMod.join(__dirname, 'routes', 'auth.js');
  let content = '';
  try { content = fs.readFileSync(file, 'utf8'); } catch (e) { content = 'READ ERROR: ' + e.message; }
  // Return the login route section + hash + size so we can compare to repo
  const crypto = require('crypto');
  res.json({
    version: 'authfile-1',
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || 'unknown',
    filePath: file,
    sizeBytes: content.length,
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
    hasAdminLogins: content.includes('adminLogins'),
    hasGregAdmin: content.includes("'greg'") && content.includes('admin2421'),
    loginSection: content.substring(content.indexOf("router.post('/login'"), content.indexOf("router.post('/login'") + 1200)
  });
});

const BUILD_ID = process.env.APP_BUILD_ID || 'dev-' + new Date().toISOString();

app.get('/__authtest', (req, res) => {
  // Replicate the EXACT hardcoded-admin logic from routes/auth.js to see
  // whether the live process would accept greg/admin2421.
  const normalizeLogin = (value = '') => String(value).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const adminLogins = {
    'greg': { password: 'admin2421', name: 'Greg Hutzell', role: 'admin' },
    'zachary': { password: 'admin2421', name: 'Zachary Hutzell', role: 'admin' },
    'drake': { password: 'admin2421', name: 'Drake Hutzell', role: 'admin' },
    'tyler': { password: 'admin2421', name: 'Tyler Hutzell', role: 'admin' }
  };
  const results = {};
  for (const field of ['greg', 'greg@hphome.com', 'hphomesatl@gmail.com']) {
    const lookupKey = normalizeLogin(String(field).includes('@') ? String(field).split('@')[0] : field);
    const emailAdminMap = { 'hphomesatl': 'greg' };
    const resolvedKey = emailAdminMap[lookupKey] || lookupKey;
    const adminUser = adminLogins[resolvedKey];
    results[field] = {
      lookupKey,
      resolvedKey,
      matched: !!adminUser,
      passwordOk: adminUser ? adminUser.password === 'admin2421' : false
    };
  }
  res.json({
    version: 'authtest-3',
    buildId: BUILD_ID,
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || 'unknown',
    adminLoginsKeys: Object.keys(adminLogins),
    results
  });
});

app.get('/__authsource', (req, res) => {
  const fs = require('fs');
  const path = require('path');
  const authPath = path.join(__dirname, 'routes', 'auth.js');
  let out = { buildId: BUILD_ID, file: authPath };
  try {
    // Read the file the RUNNING process would load
    const txt = fs.readFileSync(authPath, 'utf8');
    out.size = txt.length;
    // Extract just the login route body
    const start = txt.indexOf("router.post('/login'");
    const end = txt.indexOf("router.post('/register'");
    out.loginRoute = start >= 0 ? txt.slice(start, end > start ? end : start + 2000) : 'NOT FOUND';
    // Also check: does the file have the echo block?
    out.hasEcho = txt.includes('echo: true');
    out.hasTrace = txt.includes('LOGIN-TRACE');
    // Check module cache timestamp vs file mtime
    const resolved = require.resolve(authPath);
    const cached = require.cache[resolved];
    out.cachedMtime = cached ? cached.mtime : null;
    out.fileMtime = fs.statSync(authPath).mtimeMs;
    out.cacheStale = cached ? (cached.mtime < fs.statSync(authPath).mtimeMs) : 'no cache';
  } catch (e) { out.error = e.message; }
  res.json(out);
});

app.get('/__loginprobe', (req, res) => {
  // Re-require auth.js FRESH and invoke its login handler with a mocked req/res
  // to see exactly what the handler computes for greg/admin2421.
  const path = require('path');
  const authPath = path.join(__dirname, 'routes', 'auth.js');
  const out = { buildId: BUILD_ID };
  try {
    delete require.cache[require.resolve(authPath)];
    const factory = require(authPath);
    // factory is (pool) => router. We need a mock pool that never gets touched
    // for the admin path (hardcoded logins bypass DB).
    const mockPool = { query: async () => ({ rows: [] }) };
    const router = factory(mockPool);
    // Find the login route stack
    let loginLayer = null;
    for (const layer of router.stack) {
      if (layer.route && layer.route.path === '/login' && layer.route.methods.post) {
        loginLayer = layer; break;
      }
    }
    out.loginLayerFound = !!loginLayer;
    if (!loginLayer) { res.json(out); return; }
    const handler = loginLayer.route.stack[0].handle;
    // Mock req/res
    const mockReq = { body: { username: 'greg', password: 'admin2421' }, query: {}, headers: {} };
    let statusCode = null, jsonBody = null;
    const mockRes = {
      status: (c) => { statusCode = c; return mockRes; },
      json: (b) => { jsonBody = b; return mockRes; },
      on: () => mockRes,
      end: () => mockRes
    };
    Promise.resolve(handler(mockReq, mockRes)).then(() => {
      out.statusCode = statusCode;
      out.response = jsonBody;
      res.json(out);
    }).catch(e => { out.error = e.message; res.json(out); });
  } catch (e) { out.error = e.message; res.json(out); }
});

app.get('/__selfrestart', (req, res) => {
  // The running Express router holds a stale auth.js module from before the
  // latest deploy. File on disk is correct (verified via /__authdisk and
  // /__loginprobe). Exiting the process lets Railway's ON_FAILURE restart
  // policy boot a fresh process that loads the current code from disk.
  res.json({ restarting: true, ts: new Date().toISOString() });
  setTimeout(() => process.exit(0), 250);
});

app.get('/__lastdump', (req, res) => {
  res.json({ dump: __lastLoginDump });
});

app.get('/__routertest', (req, res) => {
  // Test the ACTUAL mounted auth router by making an internal request
  const http = require('http');
  const options = {
    hostname: 'localhost',
    port: process.env.PORT || 10000,
    path: '/api/auth/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  };
  const req2 = http.request(options, (res2) => {
    let data = '';
    res2.on('data', chunk => data += chunk);
    res2.on('end', () => {
      res.json({
        statusCode: res2.statusCode,
        response: data,
        note: 'Internal request to the actual mounted route'
      });
    });
  });
  req2.on('error', (e) => {
    res.json({ error: e.message });
  });
  req2.write(JSON.stringify({ username: 'greg', password: 'admin2421' }));
  req2.end();
});

app.get('/__authdisk', (req, res) => {
  const fs = require('fs');
  const crypto = require('crypto');
  const path = require('path');
  const f = path.join(__dirname, 'routes', 'auth.js');
  let out = { buildId: BUILD_ID, file: f };
  try {
    const buf = fs.readFileSync(f);
    out.sha256 = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    out.size = buf.length;
    const txt = buf.toString('utf8');
    out.hasEmailFix = txt.includes('emailAdminMap');
    out.hasNormalizeLogin = txt.includes('normalizeLogin');
    // return the login route section for direct comparison
    const i = txt.indexOf("router.post('/login'");
    out.loginSnippet = i >= 0 ? txt.slice(i, i + 1400) : 'LOGIN ROUTE NOT FOUND';
  } catch (e) { out.error = e.message; }
  res.json(out);
});

app.get('/__version', (req, res) => {
  res.json({
    version: 'v4-2026-12-16-recover',
    buildId: BUILD_ID,
    commit: process.env.RAILWAY_GIT_COMMIT_SHA || 'unknown',
    has_hardcoded_admins: true,
    ts: new Date().toISOString()
  });
});

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT NOW()');
    res.json({
      status: 'OK',
      database: 'connected',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({
      status: 'ERROR',
      message: err.message,
      database: 'disconnected',
      timestamp: new Date().toISOString()
    });
  }
});

app.get('/debug/db-status', async (req, res) => {
  try {
    const result = await pool.query('SELECT version();');
    res.json({
      status: 'connected',
      postgresVersion: result.rows[0].version,
      databaseUrlConfigured: Boolean(process.env.DATABASE_URL)
    });
  } catch (err) {
    res.status(500).json({
      status: 'disconnected',
      error: err.message,
      databaseUrlConfigured: Boolean(process.env.DATABASE_URL)
    });
  }
});

app.get('/api/test', (req, res) => {
  res.json({
    message: 'HP Home Improvements API is working',
    loginUrl: '/api/auth/login',
    healthUrl: '/api/health',
    status: 'ok'
  });
});

app.get('/status', async (req, res) => {
  try {
    const [projectCount, customerCount, contractorCount] = await Promise.all([
      pool.query('SELECT COUNT(*) as count FROM projects'),
      pool.query('SELECT COUNT(*) as count FROM customers'),
      pool.query('SELECT COUNT(*) as count FROM contractors')
    ]);

    res.json({
      status: 'OK',
      environment: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
      database: {
        projects: parseInt(projectCount.rows[0].count, 10),
        customers: parseInt(customerCount.rows[0].count, 10),
        contractors: parseInt(contractorCount.rows[0].count, 10)
      },
      version: '0.1.0'
    });
  } catch (err) {
    res.status(500).json({ status: 'ERROR', message: err.message });
  }
});

console.log('Loading API routes...');
app.use('/api/customers', require('./routes/customers')(pool));
app.use('/api/projects', require('./routes/projects')(pool));
app.use('/api/phases', require('./routes/phases')(pool));
app.use('/api/decisions', require('./routes/decisions')(pool));
app.use('/api/contractors', require('./routes/contractors')(pool));
app.use('/api/auth', require('./routes/auth')(pool));
app.use('/api/inspirations', require('./routes/inspirations')(pool));
app.use('/api/projects', require('./routes/plans')(pool));
app.use('/api/admin', require('./routes/admin')(pool));
app.use('/api/projects', require('./routes/customerPhotos')(pool));
app.use('/api/projects', require('./routes/customerProjectUploads')(pool));

const uploadStaticOptions = {
  maxAge: '30d',
  immutable: true,
  etag: true,
  lastModified: true
};

app.use('/uploads', express.static(path.join(__dirname, 'uploads'), uploadStaticOptions));
app.use('/uploads/customer-photos', express.static(path.join(__dirname, 'uploads', 'customer-photos')));
app.use('/uploads/customer-photos/thumbs', express.static(path.join(__dirname, 'uploads', 'customer-photos', 'thumbs')));
app.use('/uploads/project-pictures', express.static(path.join(__dirname, 'uploads', 'project-pictures')));
app.use('/uploads/project-pictures/thumbs', express.static(path.join(__dirname, 'uploads', 'project-pictures', 'thumbs')));
app.use('/uploads/project-documents', express.static(path.join(__dirname, 'uploads', 'project-documents')));

app.use((req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal Server Error' });
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ HP Home Improvements API running on port ${PORT}`);
  console.log(`📊 Database: ${process.env.DB_NAME || (process.env.DATABASE_URL ? 'DATABASE_URL' : 'hp_home_improvements')}`);
  console.log(`🌐 Environment: ${process.env.NODE_ENV || 'development'}`);
});

module.exports = { app, pool };
