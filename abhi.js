require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();
app.set('trust proxy', 1);

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const IS_PROD = process.env.NODE_ENV === 'production';

if (!process.env.JWT_SECRET) {
  console.warn('[WARN] JWT_SECRET not set. Using an ephemeral runtime secret.');
}

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}
const db = new sqlite3.Database(path.join(dataDir, 'mudra_loan.db'));

const dbRun = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });

const dbGet = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });

const dbAll = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "https://cdn.tailwindcss.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"]
      }
    }
  })
);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { error: 'Too many authentication attempts. Please try again later.' }
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 150,
  message: { error: 'Too many requests. Please slow down.' }
});

app.use('/api/', apiLimiter);
app.use('/api/auth/', authLimiter);

const VALID_LOAN_TYPES = ['Personal Loan', 'Business Loan', 'Home Loan', 'Education Loan'];
const VALID_STATUSES = ['Submitted', 'Under Review', 'Forwarded to Partner Lender', 'Approved', 'Rejected'];
const VALID_EMPLOYMENT = ['Salaried', 'Self-Employed', 'Business Owner', 'Student / Co-Applicant'];

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
const isValidPhone = (phone) => /^[6-9]\d{9}$/.test(String(phone || '').trim());
const sanitizeText = (val, maxLen = 200) => String(val || '').trim().slice(0, maxLen);

async function initDb() {
  await dbRun(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS partner_lenders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      lender_type TEXT NOT NULL,
      rbi_reg_note TEXT NOT NULL,
      specialties TEXT NOT NULL,
      indicative_roi TEXT NOT NULL,
      processing_fee TEXT NOT NULL,
      max_amount TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS loan_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tracking_id TEXT UNIQUE NOT NULL,
      user_id INTEGER,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      loan_type TEXT NOT NULL,
      requested_amount INTEGER NOT NULL,
      tenure_months INTEGER NOT NULL,
      employment_type TEXT NOT NULL,
      monthly_income INTEGER NOT NULL,
      preferred_lender TEXT,
      assigned_lender TEXT,
      purpose TEXT,
      status TEXT NOT NULL DEFAULT 'Submitted',
      admin_remarks TEXT DEFAULT 'Application received. Initial verification in queue.',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@mudraloan.in').toLowerCase();
  const adminPass = process.env.ADMIN_PASSWORD || 'ChangeMe@2026!';
  const existingAdmin = await dbGet(`SELECT id FROM users WHERE email = ?`, [adminEmail]);

  if (!existingAdmin) {
    const hash = await bcrypt.hash(adminPass, 10);
    await dbRun(
      `INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, 'admin')`,
      ['Mudra Admin', adminEmail, '9000000000', hash]
    );
  }

  const lenderCount = await dbGet(`SELECT COUNT(*) AS count FROM partner_lenders`);
  if (lenderCount.count === 0) {
    const lenders = [
      ['Surya FinServe NBFC Ltd.', 'RBI-Registered NBFC (Illustrative Partner)', 'NBFC Reg. No. N-14.XXXXX', 'Personal Loan, Business Loan', '10.75% - 18.50% p.a.', 'Up to 2.0% + GST', '₹40 Lakhs'],
      ['Bharat Vikas Commercial Bank', 'Scheduled Commercial Bank (Illustrative Partner)', 'RBI Scheduled Bank Partner', 'Home Loan, Business Loan, Personal Loan', '8.60% - 13.25% p.a.', '0.50% - 1.00% + GST', '₹3 Crore'],
      ['Nirman Housing Finance Ltd.', 'Housing Finance Company (Illustrative Partner)', 'NHB / RBI Registered HFC', 'Home Loan', '8.50% - 11.40% p.a.', '0.50% + GST', '₹5 Crore'],
      ['Vidya EduFin Corporation', 'Education NBFC (Illustrative Partner)', 'NBFC Reg. No. B-05.XXXXX', 'Education Loan (India & Abroad)', '9.25% - 13.75% p.a.', '1.00% + GST', '₹1.5 Crore']
    ];
    for (const l of lenders) {
      await dbRun(
        `INSERT INTO partner_lenders (name, lender_type, rbi_reg_note, specialties, indicative_roi, processing_fee, max_amount) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        l
      );
    }
  }
}

function setAuthCookie(res, user) {
  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role, full_name: user.full_name },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  res.cookie('mudra_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD,
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

function getOptionalUser(req) {
  const token = req.cookies?.mudra_token;
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const user = getOptionalUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  const user = getOptionalUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  if (user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  req.user = user;
  next();
}

function generateTrackingId() {
  return `ML-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;
}

app.post('/api/auth/register', async (req, res) => {
  try {
    const fullName = sanitizeText(req.body.full_name, 80);
    const email = sanitizeText(req.body.email, 120).toLowerCase();
    const phone = sanitizeText(req.body.phone, 15);
    const password = String(req.body.password || '');

    if (fullName.length < 2) return res.status(400).json({ error: 'Please enter a valid full name.' });
    if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (!isValidPhone(phone)) return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

    const existing = await dbGet(`SELECT id FROM users WHERE email = ? OR phone = ?`, [email, phone]);
    if (existing) return res.status(409).json({ error: 'An account with this email or mobile number already exists.' });

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await dbRun(
      `INSERT INTO users (full_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, 'customer')`,
      [fullName, email, phone, passwordHash]
    );

    const newUser = { id: result.lastID, full_name: fullName, email, phone, role: 'customer' };
    setAuthCookie(res, newUser);
    res.status(201).json({ user: newUser });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Unable to register right now. Please try again.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const identifier = sanitizeText(req.body.identifier, 120).toLowerCase();
    const password = String(req.body.password || '');
    if (!identifier || !password) return res.status(400).json({ error: 'Email/Mobile and password are required.' });

    const user = await dbGet(
      `SELECT id, full_name, email, phone, password_hash, role FROM users WHERE email = ? OR phone = ?`,
      [identifier, identifier]
    );
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const safeUser = { id: user.id, full_name: user.full_name, email: user.email, phone: user.phone, role: user.role };
    setAuthCookie(res, safeUser);
    res.json({ user: safeUser });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('mudra_token');
  res.json({ message: 'Logged out successfully.' });
});

app.get('/api/auth/me', async (req, res) => {
  const tokenUser = getOptionalUser(req);
  if (!tokenUser) return res.json({ user: null });
  try {
    const user = await dbGet(`SELECT id, full_name, email, phone, role FROM users WHERE id = ?`, [tokenUser.id]);
    res.json({ user: user || null });
  } catch {
    res.json({ user: null });
  }
});

app.get('/api/lenders', async (req, res) => {
  try {
    const lenders = await dbAll(`SELECT * FROM partner_lenders WHERE active = 1 ORDER BY id ASC`);
    res.json({ lenders });
  } catch {
    res.status(500).json({ error: 'Failed to load partner lenders.' });
  }
});

app.post('/api/applications', async (req, res) => {
  try {
    const tokenUser = getOptionalUser(req);
    const fullName = sanitizeText(req.body.full_name, 80);
    const phone = sanitizeText(req.body.phone, 15);
    const email = sanitizeText(req.body.email, 120).toLowerCase();
    const city = sanitizeText(req.body.city, 60);
    const state = sanitizeText(req.body.state, 60);
    const loanType = sanitizeText(req.body.loan_type, 40);
    const requestedAmount = Number(req.body.requested_amount);
    const tenureMonths = Number(req.body.tenure_months);
    const employmentType = sanitizeText(req.body.employment_type, 40);
    const monthlyIncome = Number(req.body.monthly_income);
    const preferredLender = sanitizeText(req.body.preferred_lender || 'Auto-Match Best Partner', 80);
    const purpose = sanitizeText(req.body.purpose || '', 250);
    const consent = Boolean(req.body.consent);

    if (!consent) return res.status(400).json({ error: 'Please accept the disclaimer and terms to proceed.' });
    if (fullName.length < 2) return res.status(400).json({ error: 'Please enter a valid full name.' });
    if (!isValidPhone(phone)) return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
    if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (!city || !state) return res.status(400).json({ error: 'City and State are required.' });
    if (!VALID_LOAN_TYPES.includes(loanType)) return res.status(400).json({ error: 'Invalid loan type.' });
    if (!VALID_EMPLOYMENT.includes(employmentType)) return res.status(400).json({ error: 'Invalid employment type.' });
    if (!Number.isFinite(requestedAmount) || requestedAmount < 10000 || requestedAmount > 50000000) {
      return res.status(400).json({ error: 'Requested loan amount must be between ₹10,000 and ₹5,00,00,000.' });
    }
    if (!Number.isFinite(tenureMonths) || tenureMonths < 6 || tenureMonths > 360) {
      return res.status(400).json({ error: 'Tenure must be between 6 and 360 months.' });
    }
    if (!Number.isFinite(monthlyIncome) || monthlyIncome < 5000) {
      return res.status(400).json({ error: 'Please enter a valid monthly income (minimum ₹5,000).' });
    }

    let trackingId = generateTrackingId();
    for (let i = 0; i < 5; i++) {
      const exists = await dbGet(`SELECT id FROM loan_applications WHERE tracking_id = ?`, [trackingId]);
      if (!exists) break;
      trackingId = generateTrackingId();
    }

    await dbRun(
      `INSERT INTO loan_applications (
        tracking_id, user_id, full_name, phone, email, city, state,
        loan_type, requested_amount, tenure_months, employment_type,
        monthly_income, preferred_lender, assigned_lender, purpose, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted')`,
      [
        trackingId, tokenUser ? tokenUser.id : null, fullName, phone, email, city, state,
        loanType, Math.round(requestedAmount), Math.round(tenureMonths), employmentType,
        Math.round(monthlyIncome), preferredLender,
        preferredLender === 'Auto-Match Best Partner' ? 'Pending Partner Assignment' : preferredLender, purpose
      ]
    );

    res.status(201).json({ message: 'Application submitted successfully.', tracking_id: trackingId });
  } catch (err) {
    console.error('Application submit error:', err);
    res.status(500).json({ error: 'Failed to submit application. Please try again.' });
  }
});

app.get('/api/applications/track', async (req, res) => {
  try {
    const trackingId = sanitizeText(req.query.trackingId, 30).toUpperCase();
    const phone = sanitizeText(req.query.phone, 15);
    if (!trackingId || !isValidPhone(phone)) {
      return res.status(400).json({ error: 'Valid Tracking ID and 10-digit Mobile Number are required.' });
    }
    const appRecord = await dbGet(
      `SELECT tracking_id, full_name, loan_type, requested_amount, tenure_months,
              assigned_lender, status, admin_remarks, created_at, updated_at
       FROM loan_applications WHERE tracking_id = ? AND phone = ?`,
      [trackingId, phone]
    );
    if (!appRecord) return res.status(404).json({ error: 'No matching application found.' });
    res.json({ application: appRecord });
  } catch {
    res.status(500).json({ error: 'Unable to track application right now.' });
  }
});

app.get('/api/customer/applications', requireAuth, async (req, res) => {
  try {
    const user = await dbGet(`SELECT id, phone FROM users WHERE id = ?`, [req.user.id]);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const applications = await dbAll(
      `SELECT id, tracking_id, loan_type, requested_amount, tenure_months,
              assigned_lender, status, admin_remarks, created_at, updated_at
       FROM loan_applications WHERE user_id = ? OR phone = ? ORDER BY created_at DESC`,
      [user.id, user.phone]
    );
    res.json({ applications });
  } catch {
    res.status(500).json({ error: 'Failed to fetch your applications.' });
  }
});

app.get('/api/admin/stats', requireAdmin, async (req, res) => {
  try {
    const totalApps = await dbGet(`SELECT COUNT(*) AS count, COALESCE(SUM(requested_amount), 0) AS total_amount FROM loan_applications`);
    const pendingApps = await dbGet(`SELECT COUNT(*) AS count FROM loan_applications WHERE status IN ('Submitted', 'Under Review', 'Forwarded to Partner Lender')`);
    const approvedApps = await dbGet(`SELECT COUNT(*) AS count FROM loan_applications WHERE status = 'Approved'`);
    const totalCustomers = await dbGet(`SELECT COUNT(*) AS count FROM users WHERE role = 'customer'`);
    res.json({
      stats: {
        total_applications: totalApps.count,
        total_requested_amount: totalApps.total_amount,
        active_pipeline: pendingApps.count,
        approved_applications: approvedApps.count,
        total_customers: totalCustomers.count
      }
    });
  } catch {
    res.status(500).json({ error: 'Failed to load dashboard stats.' });
  }
});

app.get('/api/admin/applications', requireAdmin, async (req, res) => {
  try {
    const statusFilter = sanitizeText(req.query.status || '', 40);
    const search = sanitizeText(req.query.search || '', 60);
    let sql = `SELECT * FROM loan_applications WHERE 1=1`;
    const params = [];
    if (statusFilter && VALID_STATUSES.includes(statusFilter)) {
      sql += ` AND status = ?`;
      params.push(statusFilter);
    }
    if (search) {
      sql += ` AND (tracking_id LIKE ? OR full_name LIKE ? OR phone LIKE ? OR city LIKE ?)`;
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    sql += ` ORDER BY created_at DESC LIMIT 200`;
    const applications = await dbAll(sql, params);
    res.json({ applications });
  } catch {
    res.status(500).json({ error: 'Failed to load applications.' });
  }
});

app.patch('/api/admin/applications/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = sanitizeText(req.body.status, 40);
    const assignedLender = sanitizeText(req.body.assigned_lender, 80);
    const adminRemarks = sanitizeText(req.body.admin_remarks, 300);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid application ID.' });
    if (!VALID_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status value.' });

    const result = await dbRun(
      `UPDATE loan_applications SET status = ?, assigned_lender = ?, admin_remarks = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, assignedLender || 'Pending Partner Assignment', adminRemarks || 'Status updated by team.', id]
    );
    if (result.changes === 0) return res.status(404).json({ error: 'Application not found.' });
    res.json({ message: 'Application updated successfully.' });
  } catch {
    res.status(500).json({ error: 'Failed to update application.' });
  }
});

app.get('/api/admin/customers', requireAdmin, async (req, res) => {
  try {
    const customers = await dbAll(`
      SELECT u.id, u.full_name, u.email, u.phone, u.created_at, COUNT(a.id) AS application_count
      FROM users u LEFT JOIN loan_applications a ON a.user_id = u.id OR a.phone = u.phone
      WHERE u.role = 'customer' GROUP BY u.id ORDER BY u.created_at DESC LIMIT 200
    `);
    res.json({ customers });
  } catch {
    res.status(500).json({ error: 'Failed to load customers.' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

initDb().then(() => {
  app.listen(PORT, () => console.log(`Mudra Loan running on port ${PORT}`));
}).catch((err) => {
  console.error('Database initialization failed:', err);
  process.exit(1);
});