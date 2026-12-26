import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const rootDir = process.cwd();

async function verifyConfigs() {
  const pkg = JSON.parse(await fs.readFile(path.join(rootDir, 'package.json'), 'utf8'));
  const vercelCfg = JSON.parse(await fs.readFile(path.join(rootDir, 'vercel.json'), 'utf8'));
  assert.equal(pkg.type, 'module');
  assert.ok(pkg.dependencies['@neondatabase/serverless']);
  assert.ok(pkg.dependencies['@vercel/functions']);
  assert.ok(vercelCfg.functions?.['api/**']);
  console.log('✓ Configs valid (package.json, vercel.json)');
}

async function verifyBackendModules() {
  const importMod = (rel) => import(pathToFileURL(path.join(rootDir, rel)).href);

  const db = await importMod('lib/db.js');
  assert.equal(typeof db.getSql, 'function');
  assert.equal(typeof db.ensureSchema, 'function');

  const ov = await importMod('lib/ovulation.js');
  const dates = ov.computeCycleDates({
    last_period_date: '2026-11-01',
    cycle_length: 28,
    luteal_phase: 14,
  });
  assert.deepEqual(dates, {
    ovulation_date: '2026-11-15',
    fertile_start: '2026-11-10',
    fertile_end: '2026-11-16',
    next_period_date: '2026-11-29',
  });

  const validRec = ov.validateRecordPayload({
    person_name: 'Ana García',
    person_email: 'ANA@EXAMPLE.COM',
    last_period_date: '2026-11-01',
    cycle_length: 28,
    period_duration: 5,
    luteal_phase: 14,
    cycle_regularity: 'regular',
    notes: 'Sin novedades',
  });
  assert.equal(validRec.ok, true);
  assert.equal(validRec.value.person_email, 'ana@example.com');

  const badDate = ov.validateRecordPayload({
    person_name: 'Ana',
    last_period_date: '2026-02-30',
    cycle_length: 28,
    period_duration: 5,
    luteal_phase: 14,
    cycle_regularity: 'regular',
  });
  assert.equal(badDate.ok, false);

  const badCycle = ov.validateRecordPayload({
    person_name: 'Ana',
    last_period_date: '2026-11-01',
    cycle_length: 99,
    period_duration: 5,
    luteal_phase: 14,
    cycle_regularity: 'regular',
  });
  assert.equal(badCycle.ok, false);

  const auth = await importMod('lib/auth.js');
  const hash = auth.hashPassword('secreto123');
  assert.equal(auth.verifyPassword('secreto123', hash), true);
  assert.equal(auth.verifyPassword('incorrecta', hash), false);

  const reg = await importMod('api/auth/register.js');
  const login = await importMod('api/auth/login.js');
  const logout = await importMod('api/auth/logout.js');
  const me = await importMod('api/auth/me.js');
  const records = await importMod('api/records.js');

  assert.equal(typeof reg.POST, 'function');
  assert.equal(typeof login.POST, 'function');
  assert.equal(typeof logout.POST, 'function');
  assert.equal(typeof me.GET, 'function');
  assert.equal(typeof records.GET, 'function');
  assert.equal(typeof records.POST, 'function');
  assert.equal(typeof records.PUT, 'function');
  assert.equal(typeof records.DELETE, 'function');
  console.log('✓ Backend modules, exports, ovulation math, and password hashing valid');
}

function extractCssBlock(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\s*\\}`));
  return match ? match[1] : '';
}

function extractCssVarDefs(block) {
  const defs = new Set();
  for (const m of block.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) {
    defs.add(m[1]);
  }
  return defs;
}

async function verifyFrontend() {
  const readPublic = (rel) => fs.readFile(path.join(rootDir, 'public', rel), 'utf8');
  const page = await readPublic('index.html');
  const css = await readPublic('css/styles.css');
  const jsCode = await readPublic('js/app.js');
  // app.js también genera HTML, así que se revisa junto con la página
  const html = page + jsCode;

  assert.ok(page.includes('<link rel="stylesheet" href="css/styles.css">'), 'index.html no carga css/styles.css');
  assert.ok(page.includes('<script src="js/app.js"></script>'), 'index.html no carga js/app.js');

  const rootVars = extractCssVarDefs(extractCssBlock(css, ':root'));
  const darkVars = extractCssVarDefs(extractCssBlock(css, '[data-theme="dark"]'));
  const grayVars = extractCssVarDefs(extractCssBlock(css, '[data-theme="gray"]'));

  for (const v of darkVars) {
    assert.ok(grayVars.has(v), `Theme variable ${v} in [data-theme="dark"] missing in [data-theme="gray"]`);
  }

  for (const m of (html + css).matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*\)/g)) {
    assert.ok(rootVars.has(m[1]), `Referenced CSS var(${m[1]}) not defined in :root`);
  }

  new vm.Script(jsCode, { filename: 'public/js/app.js' });

  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of jsCode.matchAll(/getElementById\('([^']+)'\)/g)) {
    assert.ok(htmlIds.has(m[1]), `getElementById('${m[1]}') has no matching id in HTML`);
  }

  const inlineCalls = new Set();
  for (const m of html.matchAll(/\bon(?:click|input|submit)="([^"]+)"/g)) {
    for (const fnMatch of m[1].matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g)) {
      if (fnMatch[1] !== 'preventDefault' && fnMatch[1] !== 'Number') {
        inlineCalls.add(fnMatch[1]);
      }
    }
  }
  for (const fnName of inlineCalls) {
    assert.ok(
      new RegExp(`function\\s+${fnName}\\b`).test(jsCode),
      `Inline handler calls undefined function ${fnName}()`
    );
  }

  // Execute theme cycling and calculator inside a mocked DOM sandbox
  const elements = new Map();
  const makeEl = (id) => {
    const el = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      title: '',
      required: false,
      disabled: false,
      autocomplete: '',
      style: {},
      attributes: {},
      className: '',
      classList: {
        toggle() {},
        add() {},
      },
      children: [],
      appendChild(child) {
        this.children.push(child);
      },
      setAttribute(k, v) {
        this.attributes[k] = v;
      },
      reset() {},
    };
    elements.set(id, el);
    return el;
  };

  for (const id of htmlIds) {
    makeEl(id);
  }

  const storageData = {};
  const docElAttrs = {};
  const sandbox = {
    window: {
      localStorage: {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(storageData, k) ? storageData[k] : null),
        setItem: (k, v) => {
          storageData[k] = String(v);
        },
      },
      scrollTo() {},
      confirm: () => true,
    },
    document: {
      documentElement: {
        setAttribute(k, v) {
          docElAttrs[k] = v;
        },
        getAttribute(k) {
          return Object.prototype.hasOwnProperty.call(docElAttrs, k) ? docElAttrs[k] : null;
        },
        removeAttribute(k) {
          delete docElAttrs[k];
        },
      },
      getElementById(id) {
        return elements.get(id) || null;
      },
      createElement() {
        return makeEl(`_tmp_${Math.random()}`);
      },
      addEventListener() {},
    },
    fetch: async (url) => {
      if (url === '/api/records') {
        return { ok: true, json: async () => ({ records: [] }) };
      }
      return { ok: true, json: async () => ({ authenticated: false, user: null }) };
    },
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    parseInt,
    encodeURIComponent,
  };

  vm.runInNewContext(jsCode, sandbox);

  assert.equal(sandbox.initTheme(), 'light');
  assert.equal(sandbox.cycleTheme(), 'dark');
  assert.equal(docElAttrs['data-theme'], 'dark');
  assert.equal(storageData.ovulacion_theme, 'dark');
  assert.equal(sandbox.cycleTheme(), 'gray');
  assert.equal(docElAttrs['data-theme'], 'gray');
  assert.equal(sandbox.cycleTheme(), 'light');
  assert.equal(docElAttrs['data-theme'], undefined);

  await sandbox.bootstrapApp();
  assert.notEqual(elements.get('appContent').style.display, 'none');
  assert.equal(elements.get('authModal').style.display, 'none');
  assert.equal(elements.get('guestAuthButtons').style.display, 'inline-flex');
  assert.equal(elements.get('userSessionBar').style.display, 'none');
  assert.equal(elements.get('savePersonGuestPrompt').style.display, 'block');
  assert.equal(elements.get('savePersonFields').style.display, 'none');
  assert.equal(elements.get('recordsGuestBanner').style.display, 'block');
  assert.equal(elements.get('recordsAuthedBody').style.display, 'none');
  assert.ok(elements.get('resOvulationDate').textContent.length > 0);
  assert.ok(elements.get('resFertileWindow').textContent.length > 0);
  assert.ok(elements.get('timelineBar').children.length > 0);
  assert.equal(elements.get('futureCyclesBody').children.length, 3);

  // El mapa, la barra y la fecha del test deben ser coherentes en todo el rango permitido
  for (let cycle = 21; cycle <= 45; cycle++) {
    for (let period = 2; period <= 10; period++) {
      for (let luteal = 10; luteal <= 16; luteal++) {
        const ctx = `ciclo ${cycle}, regla ${period}, lútea ${luteal}`;
        const ovDay = cycle - luteal;
        for (let day = 0; day < cycle; day++) {
          const { key } = sandbox.getDayPhaseMeta(day, period, ovDay);
          const isFertile = ['fertile', 'peak', 'ovulation'].includes(key);
          assert.equal(isFertile, day >= ovDay - 5 && day <= ovDay + 1, `Día ${day + 1} (${ctx})`);
        }
        const total = sandbox
          .buildPhaseSegments(cycle, period, ovDay)
          .reduce((sum, seg) => sum + seg.days, 0);
        assert.equal(total, cycle, `La barra no suma el ciclo (${ctx})`);
        const testDay = sandbox.getTestDayInCycle(cycle, luteal);
        assert.ok(testDay >= cycle && testDay >= ovDay + 14, `Test demasiado pronto (${ctx})`);
      }
    }
  }

  sandbox.openAuthModal('login');
  assert.equal(elements.get('authModal').style.display, 'flex');
  assert.equal(elements.get('confirmPasswordGroup').style.display, 'none');

  sandbox.openAuthModal('register');
  assert.equal(elements.get('authModal').style.display, 'flex');
  assert.equal(elements.get('confirmPasswordGroup').style.display, 'block');

  sandbox.closeAuthModal();
  assert.equal(elements.get('authModal').style.display, 'none');

  sandbox.openAuthModal('login');
  await sandbox.setAuthenticatedUI({ id: 1, email: 'test@example.com', name: 'Ana' });
  assert.equal(elements.get('authModal').style.display, 'none');
  assert.equal(elements.get('guestAuthButtons').style.display, 'none');
  assert.equal(elements.get('userSessionBar').style.display, 'inline-flex');
  assert.equal(elements.get('savePersonGuestPrompt').style.display, 'none');
  assert.equal(elements.get('savePersonFields').style.display, 'block');
  assert.equal(elements.get('recordsGuestBanner').style.display, 'none');
  assert.equal(elements.get('recordsAuthedBody').style.display, 'block');

  console.log('✓ Frontend HTML, CSS variables, JS syntax, theme cycling, guest mode, modal, and calculator verified');
}

await verifyConfigs();
await verifyBackendModules();
await verifyFrontend();
