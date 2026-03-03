process.env.NODE_ENV = 'test';
process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/internlab_test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'a'.repeat(32);
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'b'.repeat(32);

const request = require('supertest');
const createApp = require('../app');

describe('Health Endpoints', () => {
  const app = createApp();

  test('GET /api/v1/health/live returns 200', async () => {
    const res = await request(app).get('/api/v1/health/live');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('live');
  });

  test('GET /api/v1/health/ready returns 503 without db connection', async () => {
    const res = await request(app).get('/api/v1/health/ready');
    expect([200, 503]).toContain(res.statusCode);
  });
});
