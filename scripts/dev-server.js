'use strict';

// 로컬 확인용 서버. 배포 환경(Vercel)에서는 public/ 정적 파일과 api/ 함수가 그대로 동작한다.

const http = require('http');
const fs = require('fs');
const path = require('path');

const diagnoseHandler = require('../api/diagnose');
const weekHandler = require('../api/week');
const questionsHandler = require('../api/questions');
const localHandler = require('../api/local');
const API = { '/api/diagnose': diagnoseHandler, '/api/week': weekHandler, '/api/questions': questionsHandler, '/api/local': localHandler };
const publicDir = path.join(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (API[url.pathname]) {
    req.query = Object.fromEntries(url.searchParams);
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (body) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(body));
    };
    await API[url.pathname](req, res);
    return;
  }

  const fileName = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const filePath = path.join(publicDir, fileName);
  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath)) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }
  res.setHeader('Content-Type', MIME[path.extname(filePath)] || 'application/octet-stream');
  res.end(fs.readFileSync(filePath));
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`http://localhost:${port} 에서 확인하세요.`);
});
