// Acceso a IndexedDB, la base de datos incluida en el navegador.
//   categories: { id, name, order }
//   entries:    { id: "2027-01:alquiler", month: "2027-01", category, amount, due, paid, note }
//   meta:       { key, value }
const DB = (() => {
  const STORES = ['categories', 'entries', 'meta'];
  const DEFAULTS = ['Alquiler', 'Expensas', 'Cochera', 'Gas Camuzzi', 'Edelap', 'Internet',
    'Tarjeta crédito', 'Tarjeta MP', 'Celular', 'Gym', 'Seguro incendio'];
  let db;

  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('gastos', 1);
      req.onupgradeneeded = () => {
        const cats = req.result.createObjectStore('categories', { keyPath: 'id' });
        req.result.createObjectStore('entries', { keyPath: 'id' });
        req.result.createObjectStore('meta', { keyPath: 'key' });
        DEFAULTS.forEach((name, order) => cats.add({ id: 'c' + (order + 1), name, order }));
      };
      req.onsuccess = () => { db = req.result; resolve(); };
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

  return { open, write, all };
})();
