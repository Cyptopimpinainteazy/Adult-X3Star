// X3STAR Creator Portal Prototype
// Simulated data + localStorage progress. Integration points marked.

const courses = [
  { id: 1, title: "Getting Started", lessons: [
    { id: 11, title: "Age & Identity Verification", done: false },
    { id: 12, title: "Platform Rules & Compliance", done: false },
    { id: 13, title: "Types of Creator Content", done: false }
  ]},
  { id: 2, title: "Getting Paid", lessons: [
    { id: 21, title: "Tips, Tokens & Monetization", done: false },
    { id: 22, title: "Streaming Configuration", done: false },
    { id: 23, title: "OBS Setup & Troubleshooting", done: false }
  ]},
  { id: 3, title: "Income Diversification", lessons: [
    { id: 31, title: "Fan Clubs & Memberships", done: false },
    { id: 32, title: "Affiliate Marketing", done: false }
  ]}
];

// Load progress from localStorage (simulated persistence)
function loadProgress() {
  const saved = localStorage.getItem('x3star_progress');
  if (saved) {
    const map = JSON.parse(saved);
    courses.forEach(c => c.lessons.forEach(l => { if (map[l.id]) l.done = true; }));
  }
}
function saveProgress() {
  const map = {};
  courses.forEach(c => c.lessons.forEach(l => { if (l.done) map[l.id] = true; }));
  localStorage.setItem('x3star_progress', JSON.stringify(map));
  updateDashboard();
}

function renderAcademy() {
  const list = document.getElementById('courseList');
  list.innerHTML = '';
  courses.forEach(course => {
    const div = document.createElement('div');
    div.innerHTML = `<h3>${course.title}</h3>`;
    course.lessons.forEach(lesson => {
      const el = document.createElement('div');
      el.className = 'lesson' + (lesson.done ? ' done' : '');
      el.innerHTML = `<span>${lesson.title}</span><button onclick="completeLesson(${lesson.id})">${lesson.done ? 'Done' : 'Mark Complete'}</button>`;
      div.appendChild(el);
    });
    list.appendChild(div);
  });
}

function completeLesson(id) {
  courses.forEach(c => c.lessons.forEach(l => { if (l.id === id) l.done = true; }));
  saveProgress();
  renderAcademy();
}

function updateDashboard() {
  const total = courses.reduce((s, c) => s + c.lessons.length, 0);
  const done = courses.reduce((s, c) => s + c.lessons.filter(l => l.done).length, 0);
  const percent = Math.round((done / total) * 100);
  const ring = document.querySelector('.progress-ring');
  if (ring) {
    ring.dataset.percent = percent;
    const circle = ring.querySelector('.fg');
    const offset = 251 - (251 * percent / 100);
    circle.style.strokeDashoffset = offset;
    ring.querySelector('.label').textContent = percent + '%';
  }
}

// Simple simulated chart
function drawChart() {
  const canvas = document.getElementById('earningsChart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#00ff99';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const x = i * 30;
    const y = 100 - Math.random() * 60;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

// Navigation
document.querySelectorAll('nav a').forEach(a => {
  a.addEventListener('click', e => {
    e.preventDefault();
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('nav a').forEach(n => n.classList.remove('active'));
    const id = a.getAttribute('href').slice(1);
    document.getElementById(id).classList.add('active');
    a.classList.add('active');
  });
});

// Init
loadProgress();
renderAcademy();
updateDashboard();
drawChart();

// Note: Earnings, audience, and recommendations are simulated.
// Real integration: pull from existing /api/studio or new /api/portal endpoints.
// Auth: reuse existing session. Progress: move to SQLite user_progress table.
