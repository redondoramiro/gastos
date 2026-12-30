// Acceso a IndexedDB, la base de datos incluida en el navegador.
//   categories: { id, name, order, usd }   usd: true si también se carga en dólares
//   entries:    { id: "2027-01:alquiler", month: "2027-01", category, amount, usd, due, paid, note }
//   meta:       { key, value }
const DB = (() => {
  const STORES = ['categories', 'entries', 'meta'];
  const DEFAULTS = ['Alquiler', 'Expensas', 'Cochera', 'Gas Camuzzi', 'Edelap', 'Internet',
    'Tarjeta crédito', 'Tarjeta MP', 'Celular', 'Gym', 'Seguro incendio'];
  let db;

  // Pasa datos de la versión 1 a la 2: tarjeta VISA con dólares y tarjeta AMEX.
  // Siempre da el mismo resultado, así todos los dispositivos quedan iguales.
  function migrate({ categories, entries }) {
    const cats = [...categories].sort((a, b) => a.order - b.order).map(c => {
      const card = c.id === 'c7' && /visa|cr[eé]dito/i.test(c.name);
      return { ...c, name: card && c.name === 'Tarjeta crédito' ? 'Tarjeta VISA' : c.name, usd: card };
    });
    if (!cats.some(c => /amex/i.test(c.name))) {
      const visa = cats.findIndex(c => c.usd);
      cats.splice(visa < 0 ? cats.length : visa + 1, 0, { id: 'amex', name: 'Tarjeta AMEX', usd: false });
    }
    return {
      categories: cats.map((c, order) => ({ ...c, order })),
      entries: entries.map(e => ({ ...e, usd: null })),
    };
  }

  function upgrade(database, tx, from) {
    if (from < 1) {
      for (const [name, keyPath] of [['categories', 'id'], ['entries', 'id'], ['meta', 'key']])
        database.createObjectStore(name, { keyPath });
      migrate({ categories: DEFAULTS.map((name, order) => ({ id: 'c' + (order + 1), name, order })), entries: [] })
        .categories.forEach(c => tx.objectStore('categories').add(c));
      return;
    }
    const cats = tx.objectStore('categories').getAll();
    const entries = tx.objectStore('entries').getAll();
    const sync = tx.objectStore('meta').get('sync');
    sync.onsuccess = () => {
      const data = migrate({ categories: cats.result, entries: entries.result });
      data.categories.forEach(c => tx.objectStore('categories').put(c));
      data.entries.forEach(e => tx.objectStore('entries').put(e));
      const conf = sync.result?.value;
      if (conf?.base) tx.objectStore('meta').put({ key: 'sync', value: { ...conf, base: migrate(conf.base) } });
    };
  }

  function open(onBlocked) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('gastos', 2);
      req.onupgradeneeded = ev => upgrade(req.result, req.transaction, ev.oldVersion);
      req.onblocked = onBlocked;
      req.onsuccess = () => {
        db = req.result;
        // Si otra ventana abre una versión más nueva de la app, esta le deja el paso.
        db.onversionchange = () => { db.close(); location.reload(); };
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
  }

  // Ejecuta fn dentro de una transacción: se guarda todo o no se guarda nada.
  function write(fn) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
      fn(name => tx.objectStore(name));
    });
  }

  function all(name) {
    return new Promise((resolve, reject) => {
      const req = db.transaction(name).objectStore(name).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  return { open, write, all, migrate };
})();
