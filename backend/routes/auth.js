const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

module.exports = (pool) => {
  const router = express.Router();
  const JWT_SECRET = process.env.JWT_SECRET || 'hp-secret-key-change-in-production';

  const adminLogins = {
    'greg': { password: 'admin2421', name: 'Greg Hutzell', role: 'admin' },
    'zachary': { password: 'admin2421', name: 'Zachary Hutzell', role: 'admin' },
    'drake': { password: 'admin2421', name: 'Drake Hutzell', role: 'admin' },
    'tyler': { password: 'admin2421', name: 'Tyler Hutzell', role: 'admin' }
  };

  router.post('/login', (req, res) => {
    const { email, username, password } = req.body || {};
    const login = (username || email || '').toLowerCase().trim();
    const admin = adminLogins[login];

    if (admin && admin.password === password) {
      const token = jwt.sign(
        { userId: uuidv4(), email: `${login}@test.com`, role: 'admin' },
        JWT_SECRET,
        { expiresIn: '7d' }
      );
      return res.json({
        token,
        user: { id: uuidv4(), email: `${login}@test.com`, name: admin.name, role: 'admin' }
      });
    }

    res.status(401).json({ error: 'Invalid credentials' });
  });

  router.post('/logout', (req, res) => res.json({ success: true }));

  return router;
};
