// Guarda los gastos en gastos.json, dentro de un repositorio privado de GitHub.
// IndexedDB queda como copia local: permite usar la app sin conexión.
//
// En la base se guarda { key: "sync", value: { repo, token, base, sha, old } }.
//   base: lo último que se supo que había en GitHub. Sirve para saber qué cambió acá y qué cambió allá.
//   old:  versiones ya reemplazadas, para descartar una respuesta atrasada de GitHub.
const Sync = (() => {
  const FILE = 'gastos.json';
  let cfg = null, app, running = false, again = false, timer;

  class SyncError extends Error {}

  /* ---------- Combinación de cambios ---------- */

  // Compara contra base: lo que no cambió acá toma el valor remoto; lo que cambió acá, queda.
  function pick(base, local, remote, firstTime) {
    const index = list => new Map(list.map(x => [x.id, x]));
    const [b, l, r] = [index(base), index(local), index(remote)];
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    return [...new Set([...l.keys(), ...r.keys()])].map(id => {
      if (firstTime) return r.get(id) ?? l.get(id);
      return same(l.get(id), b.get(id)) ? r.get(id) : l.get(id);
    }).filter(Boolean);
  }

  function merge(base, local, remote) {
    const from = normalize(base ?? { categories: [], entries: [] });
    // La primera vez no se agregan los conceptos de fábrica que no tengan gastos cargados.
    const used = new Set(local.entries.map(e => e.category));
    const localCats = base ? local.categories : local.categories.filter(c => used.has(c.id));
    const categories = pick(from.categories, localCats, remote.categories, !base);
    const ids = new Set(categories.map(c => c.id));
    const entries = pick(from.entries, local.entries, remote.entries, !base).filter(e => ids.has(e.category));
    return normalize({ categories, entries });
  }

  // Mismo orden siempre: así se pueden comparar dos versiones como texto.
  function normalize({ categories, entries }) {
    return {
      categories: [...categories].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
        .map(({ id, name, usd }, order) => ({ id, name, order, usd: usd === true })),
      entries: [...entries].sort((a, b) => a.id < b.id ? -1 : 1)
        .map(({ id, month, category, amount, usd, due, paid, note }) =>
          ({ id, month, category, amount, usd: usd ?? null, due, paid, note })),
    };
  }
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /* ---------- GitHub ---------- */

  async function api(conf, path, options = {}) {
    let res;
    try {
      res = await fetch(`https://api.github.com/repos/${conf.repo}${path}`, { ...options, cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${conf.token}` } });
    } catch {
      const err = new SyncError('Sin conexión. Los cambios quedan en este dispositivo y se suben después.');
      err.offline = true;
      throw err;
    }
    if (res.status === 401) throw new SyncError('La clave de GitHub venció o no es válida. Pegá una nueva.');
    if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0'))
      throw new SyncError('GitHub pidió esperar un rato. Los cambios se suben después.');
    if (res.status === 403) throw new SyncError('La clave no tiene permiso. Necesita "Contents: Read and write" en ese repositorio.');
    if (res.status >= 500) throw new SyncError('GitHub no responde bien en este momento. Los cambios se suben después.');
    return res;
  }

  async function checkRepo(conf) {
    const res = await api(conf, '');
    if (!res.ok) throw new SyncError(`No se encuentra ${conf.repo}, o la clave no tiene acceso a ese repositorio.`);
    if (!(await res.json()).private)
      throw new SyncError(`${conf.repo} es público y cualquiera vería tus gastos. Usá un repositorio privado.`);
  }

  function encode(text) {
    let bin = '';
    for (const byte of new TextEncoder().encode(text)) bin += String.fromCharCode(byte);
    return btoa(bin);
  }
  const decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

  // Devuelve null si el archivo todavía no existe.
  async function pull(conf) {
    const res = await api(conf, `/contents/${FILE}`);
    if (res.status === 404) { await checkRepo(conf); return null; }
    if (!res.ok) throw new SyncError(`GitHub respondió con un error (${res.status}).`);
    const file = await res.json();
    try { return { sha: file.sha, data: normalize(app.parse(decode(file.content))) }; }
    catch (err) {
      if (err.message === 'version') throw new SyncError('Hay una versión más nueva de la app. Recargá la página.');
      throw new SyncError(`${FILE} está dañado en GitHub. No se modificó. Podés recuperar una versión anterior desde su historial.`);
    }
  }

  // Devuelve el nuevo sha, o null si otro dispositivo guardó antes.
  async function push(conf, data, sha) {
    const text = JSON.stringify({ ...app.format, savedAt: new Date().toISOString(), ...data }, null, 2);
    const res = await api(conf, `/contents/${FILE}`, { method: 'PUT',
      body: JSON.stringify({ message: 'Actualizar gastos', content: encode(text), ...(sha && { sha }) }) });
    if (res.status === 409 || res.status === 422) return null;
    if (!res.ok) throw new SyncError(`GitHub no aceptó el cambio (${res.status}).`);
    return (await res.json()).content.sha;
  }

  /* ---------- Sincronización ---------- */

  async function round(conf) {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (attempt) await new Promise(r => setTimeout(r, 400 * attempt));
      let remote = await pull(conf);
      if (cfg !== conf) return;
      if (remote && conf.old.includes(remote.sha)) remote = { sha: conf.sha, data: conf.base };

      const local = normalize(app.snapshot());
      const merged = remote ? merge(conf.base, local, remote.data) : local;
      if (remote) Object.assign(conf, { base: remote.data, sha: remote.sha });
      await app.apply(equal(merged, local) ? null : merged, { key: 'sync', value: conf });
      if (remote && equal(merged, remote.data)) return;

      const sha = await push(conf, merged, remote?.sha);
      if (cfg !== conf) return;
      if (!sha) continue;
      const old = remote ? [...conf.old, remote.sha].slice(-20) : conf.old;
      Object.assign(conf, { base: merged, sha, old });
      await app.apply(null, { key: 'sync', value: conf });
      return;
    }
    throw new SyncError('No se pudo guardar en GitHub porque hubo otros cambios al mismo tiempo. Probá de nuevo.');
  }

  async function run() {
    clearTimeout(timer);
    timer = null;
    if (!cfg) return app.status('off');
    if (running) { again = true; return; }
    running = true;
    app.status('busy');
    try {
      do { again = false; await round(cfg); } while (again && cfg);
      // Si hubo otra edición durante la subida, todavía falta guardarla.
      app.status(!cfg ? 'off' : timer ? 'busy' : 'ok');
    } catch (err) {
      if (!(err instanceof SyncError)) console.error(err);
      app.status(!cfg ? 'off' : err.offline ? 'offline' : 'error',
        err instanceof SyncError ? err.message : 'Hubo un problema al guardar en GitHub. Probá de nuevo.');
    } finally { running = false; }
  }

  // Espera un momento para juntar varios cambios seguidos en un solo guardado.
  function changed() {
    if (!cfg) return;
    app.status('busy');
    clearTimeout(timer);
    timer = setTimeout(run, 1500);
  }

  async function connect(repo, token) {
    const conf = { repo, token, base: null, sha: null, old: [] };
    await checkRepo(conf);
    const remote = await pull(conf);
    if (remote && app.snapshot().entries.length && cfg?.repo !== repo && !confirm(
      'En GitHub ya hay gastos guardados. Se van a combinar con los de este dispositivo; ' +
      'si un mismo gasto está en los dos, queda el de GitHub. ¿Continuar?')) return false;
    // Si solo se cambia la clave, se conserva el estado para no perder cambios sin subir.
    if (cfg?.repo === repo) Object.assign(conf, { base: cfg.base, sha: cfg.sha, old: cfg.old });
    cfg = conf;
    await app.apply(null, { key: 'sync', value: cfg });
    await run();
    return true;
  }

  async function disconnect() {
    cfg = null;
    clearTimeout(timer);
    await app.apply(null, { key: 'sync', value: null });
    app.status('off');
  }

  function start(hooks, saved) {
    app = hooks;
    cfg = saved ?? null;
    run();
    window.addEventListener('online', run);
    // Al volver a la app trae lo nuevo; al salir sube lo pendiente.
    document.addEventListener('visibilitychange', () => { if (cfg) run(); });
  }

  return { start, run, changed, connect, disconnect, get repo() { return cfg?.repo ?? null; } };
})();
