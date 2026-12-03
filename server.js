const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'database.json');
const TOKEN_SECRET = process.env.SESSION_SECRET || 'aksaray-belediyesi-reji-yetkili-hmac-2026';

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Hassas sunucu ve veritabanı dosyalarına doğrudan web erişimini engelle
app.use((req, res, next) => {
  const lower = (req.path || '').toLowerCase();
  if (
    lower.endsWith('database.json') ||
    lower.endsWith('server.js') ||
    lower.endsWith('package.json') ||
    lower.endsWith('package-lock.json') ||
    lower.endsWith('.bat') ||
    lower.includes('/.git')
  ) {
    return res.status(403).json({ error: 'Bu dosyaya doğrudan erişim engellenmiştir.' });
  }
  next();
});

app.use(express.static(__dirname));

// Aksaray Belediyesi Basın Yayın Varsayılan Verileri
const defaultData = {
  adminPassword: process.env.ADMIN_PASSWORD || "basin68",
  departments: [
    "Hasan Hüseyin AKSAY (Müdür)",
    "Bahtiyar BAKAR (Müdür)"
  ],
  staff: [
    { id: "stf-1", name: "Serdar YALÇINKAYA", role: "Muhabir / Metin Yazarı", unit: "Haber Birimi", canShoot: true, active: true },
    { id: "stf-2", name: "Bayram SATILMIŞ", role: "Muhabir / Editör", unit: "Haber Birimi", canShoot: true, active: true },
    { id: "stf-3", name: "Hasan TEVATIR", role: "Kameraman / Muhabir", unit: "Haber Birimi", canShoot: true, active: true },
    { id: "stf-4", name: "Rabia ÖZKAYA", role: "Sosyal Medya Uzmanı", unit: "Sosyal Medya Ekibi", canShoot: true, active: true },
    { id: "stf-5", name: "Muharrem SELÇUK", role: "Sosyal Medya Uzmanı", unit: "Sosyal Medya Ekibi", canShoot: true, active: true },
    { id: "stf-6", name: "Tamer Efe ÇAR", role: "Sosyal Medya Uzmanı", unit: "Sosyal Medya Ekibi", canShoot: true, active: true },
    { id: "stf-7", name: "Levent AKYAYLA", role: "Reji & Koordinasyon", unit: "Reji Ekibi", canShoot: true, active: true },
    { id: "stf-8", name: "Ahmet Can UYAR", role: "Reji & Koordinasyon", unit: "Reji Ekibi", canShoot: true, active: true },
    { id: "stf-9", name: "Serhat IŞIKTAN", role: "Reji & Koordinasyon", unit: "Reji Ekibi", canShoot: true, active: true },
    { id: "stf-10", name: "Doğanay PARMAKSIZ", role: "Kameraman / Çekim", unit: "Çekim Ekibi", canShoot: true, active: true },
    { id: "stf-11", name: "Asude ÖZTÜRK", role: "Fotoğraf & Kamera", unit: "Çekim Ekibi", canShoot: true, active: true },
    { id: "stf-12", name: "Oktay İNCE", role: "Kameraman / Çekim", unit: "Çekim Ekibi", canShoot: true, active: true },
    { id: "stf-13", name: "Kamilla", role: "Prodüksiyon & Çekim", unit: "Çekim Ekibi", canShoot: true, active: true },
    { id: "stf-14", name: "Emirhan ÜNAL", role: "Drone Operatörü & Kamera", unit: "Çekim Ekibi", canShoot: true, active: true },
    { id: "stf-15", name: "Büşra Seda BOYAR", role: "Spiker / Sunucu", unit: "Spikerler", canShoot: true, active: true },
    { id: "stf-16", name: "Şirin ERDOĞAN", role: "Spiker / Sunucu", unit: "Spikerler", canShoot: true, active: true },
    { id: "stf-17", name: "Tolga YALÇINKAYA", role: "Spiker / Sunucu", unit: "Spikerler", canShoot: true, active: true }
  ],
  jobs: [],
  reports: {}
};

function getDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(DB_FILE, JSON.stringify(defaultData, null, 2), 'utf-8');
      return defaultData;
    }
    const content = fs.readFileSync(DB_FILE, 'utf-8');
    const data = JSON.parse(content);
    if (!data.adminPassword) data.adminPassword = process.env.ADMIN_PASSWORD || "basin68";
    return data;
  } catch (err) {
    console.error("Veritabanı okuma hatası:", err);
    return defaultData;
  }
}

function saveDB(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error("Veritabanı yazma hatası:", err);
    return false;
  }
}

// Geçerli yetkili şifresini belirler (Render Environment Variable > UI'dan değişen şifre > DB)
function getEffectiveAdminPassword(db) {
  if (db && db.customPassword && String(db.customPassword).trim()) {
    return String(db.customPassword).trim();
  }
  if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim()) {
    return process.env.ADMIN_PASSWORD.trim();
  }
  return String((db && db.adminPassword) || "basin68").trim();
}

function generateAuthToken(password) {
  return crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(String(password).trim())
    .digest('hex');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function checkPasswordMatch(input, actual) {
  if (!input || !actual) return false;
  return safeEqual(String(input).trim(), String(actual).trim());
}

// Sadece 5 yetkili (2 Müdür + 3 Reji) için sunucu tarafı oturum doğrulaması
function requireAdminAuth(req, res, next) {
  const db = getDB();
  const expectedToken = generateAuthToken(getEffectiveAdminPassword(db));
  const headerToken = req.headers['x-admin-token'] ||
    (req.headers['authorization'] && req.headers['authorization'].startsWith('Bearer ')
      ? req.headers['authorization'].slice(7).trim()
      : '');

  if (!headerToken || !safeEqual(headerToken, expectedToken)) {
    return res.status(401).json({
      success: false,
      error: 'Yetkisiz işlem! Bu işlem sadece Müdürler ve Reji ekibi yetkililerine açıktır.'
    });
  }
  next();
}

// ====================================================
// HERKESE AÇIK SALT OKUNUR ENDPOINTLER (İZLEME MODU)
// ====================================================
app.get('/api/data', (req, res) => {
  const data = getDB();
  res.json({
    departments: data.departments,
    staff: data.staff,
    jobs: data.jobs,
    reports: data.reports,
    hasPasswordSet: true
  });
});

app.get('/api/reports/:date', (req, res) => {
  const db = getDB();
  res.json((db.reports && db.reports[req.params.date]) || null);
});

// ====================================================
// YETKİLİ GİRİŞ & OTURUM DOĞRULAMA (MÜDÜRLER & REJİ)
// ====================================================
app.post('/api/admin/login', (req, res) => {
  const db = getDB();
  const { password } = req.body;
  if (!password) {
    return res.status(400).json({ success: false, message: 'Lütfen yetkili şifresini giriniz.' });
  }
  const validPass = getEffectiveAdminPassword(db);
  if (checkPasswordMatch(password, validPass)) {
    return res.json({
      success: true,
      message: 'Giriş başarılı.',
      role: 'admin',
      token: generateAuthToken(validPass)
    });
  }
  return res.status(401).json({
    success: false,
    message: 'Hatalı şifre! Yetkili girişi sadece Müdürler ve Reji ekibine açıktır.'
  });
});

app.get('/api/admin/verify', requireAdminAuth, (req, res) => {
  return res.json({ success: true, valid: true });
});

app.post('/api/admin/change-password', requireAdminAuth, (req, res) => {
  const db = getDB();
  const { currentPassword, newPassword } = req.body;
  const validPass = getEffectiveAdminPassword(db);

  if (!checkPasswordMatch(currentPassword, validPass)) {
    return res.status(401).json({ success: false, message: 'Mevcut şifre hatalı!' });
  }

  if (!newPassword || newPassword.trim().length < 4) {
    return res.status(400).json({ success: false, message: 'Yeni şifre en az 4 karakter olmalıdır.' });
  }

  const trimmedNew = newPassword.trim();
  db.adminPassword = trimmedNew;
  db.customPassword = trimmedNew;
  saveDB(db);
  return res.json({
    success: true,
    message: 'Şifre başarıyla güncellendi.',
    token: generateAuthToken(trimmedNew)
  });
});

// ====================================================
// YETKİLİ YAZMA ENDPOINTLERİ (SADECE MÜDÜR & REJİ)
// ====================================================
app.post('/api/jobs', requireAdminAuth, (req, res) => {
  const db = getDB();
  const newJob = {
    id: req.body.id || ('job-' + Date.now()),
    date: req.body.date || new Date().toISOString().split('T')[0],
    createdAt: req.body.createdAt || new Date().toISOString(),
    ...req.body
  };
  const existingIdx = db.jobs.findIndex(j => j.id === newJob.id);
  if (existingIdx > -1) {
    db.jobs[existingIdx] = newJob;
  } else {
    db.jobs.unshift(newJob);
  }
  saveDB(db);
  res.status(201).json(newJob);
});

app.put('/api/jobs/:id', requireAdminAuth, (req, res) => {
  const db = getDB();
  const idx = db.jobs.findIndex(j => j.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'İş bulunamadı' });
  }
  db.jobs[idx] = { ...db.jobs[idx], ...req.body, updatedAt: new Date().toISOString() };
  saveDB(db);
  res.json(db.jobs[idx]);
});

app.delete('/api/jobs/:id', requireAdminAuth, (req, res) => {
  const db = getDB();
  db.jobs = db.jobs.filter(j => j.id !== req.params.id);
  saveDB(db);
  res.json({ success: true, id: req.params.id });
});

app.post('/api/staff', requireAdminAuth, (req, res) => {
  const db = getDB();
  const newStaff = {
    id: req.body.id || ('stf-' + Date.now()),
    active: true,
    canShoot: true,
    ...req.body
  };
  db.staff.push(newStaff);
  saveDB(db);
  res.status(201).json(newStaff);
});

app.delete('/api/staff/:id', requireAdminAuth, (req, res) => {
  const db = getDB();
  db.staff = db.staff.filter(s => s.id !== req.params.id);
  saveDB(db);
  res.json({ success: true });
});

app.post('/api/reports', requireAdminAuth, (req, res) => {
  const db = getDB();
  const { date, summaryNote, pendingNote, issuesNote, preparedBy } = req.body;
  if (!date) return res.status(400).json({ error: 'Tarih gerekli' });
  if (!db.reports) db.reports = {};
  db.reports[date] = {
    date,
    summaryNote: summaryNote || '',
    pendingNote: pendingNote || '',
    issuesNote: issuesNote || '',
    preparedBy: preparedBy || 'Reji & Basın Yayın Sorumlusu',
    updatedAt: new Date().toISOString()
  };
  saveDB(db);
  res.json(db.reports[date]);
});

app.get('/api/backup/export', requireAdminAuth, (req, res) => {
  const data = getDB();
  const safeExport = {
    departments: data.departments,
    staff: data.staff,
    jobs: data.jobs,
    reports: data.reports
  };
  res.setHeader('Content-disposition', `attachment; filename=aksaray_basin_yayin_${new Date().toISOString().split('T')[0]}.json`);
  res.setHeader('Content-type', 'application/json');
  res.send(JSON.stringify(safeExport, null, 2));
});

app.post('/api/backup/restore', requireAdminAuth, (req, res) => {
  const currentDB = getDB();
  const backupData = req.body;
  if (!backupData || !backupData.jobs || !backupData.staff) {
    return res.status(400).json({ error: 'Geçersiz yedek verisi' });
  }
  const merged = {
    adminPassword: currentDB.adminPassword,
    customPassword: currentDB.customPassword,
    departments: backupData.departments || currentDB.departments,
    staff: backupData.staff,
    jobs: backupData.jobs,
    reports: backupData.reports || {}
  };
  saveDB(merged);
  res.json({ success: true, message: 'Yedek başarıyla yüklendi' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`=======================================================`);
  console.log(` T.C. Aksaray Belediyesi Basın Yayın İş Takip Portalı`);
  console.log(` Web arayüzü: http://localhost:${PORT}`);
  console.log(` Yetkili Giriş: Sadece Müdürler ve Reji Ekibi (5 Yetkili)`);
  console.log(`=======================================================`);
});
