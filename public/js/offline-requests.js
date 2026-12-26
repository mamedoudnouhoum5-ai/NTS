(() => {
  'use strict';

  const root = typeof self !== 'undefined' ? self : globalThis;
  const DB_NAME = 'nts-offline-requests';
  const STORE = 'records';
  let database;
  let flushInProgress;

  function openDatabase() {
    if (database) return database;
    if (!root.indexedDB) return Promise.reject(new Error('Le stockage hors-ligne n’est pas disponible sur cet appareil.'));
    database = new Promise((resolve, reject) => {
      const request = root.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Impossible d’ouvrir le stockage hors-ligne.'));
    }).catch((error) => {
      database = null;
      throw error;
    });
    return database;
  }

  async function transact(mode, operation) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result;
      try {
        result = operation(tx.objectStore(STORE));
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
      tx.onerror = () => reject(tx.error || new Error('Erreur de stockage hors-ligne.'));
      tx.onabort = () => reject(tx.error || new Error('Écriture hors-ligne interrompue.'));
    });
  }

  function createId() {
    if (root.crypto?.randomUUID) return root.crypto.randomUUID();
    if (!root.crypto?.getRandomValues) throw new Error('La génération sécurisée de demande hors-ligne est indisponible.');
    const bytes = new Uint8Array(16);
    root.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function enqueue(payload) {
    const record = {
      key: `pending:${payload.submissionId}`,
      id: payload.submissionId,
      payload,
      state: 'queued',
      createdAt: new Date().toISOString(),
      lastError: ''
    };
    return transact('readwrite', (store) => store.put(record)).then(() => record);
  }

  function listPending() {
    return transact('readonly', (store) => store.getAll()).then((records) =>
      records.filter((record) => record.key.startsWith('pending:')).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    );
  }

  function removePending(id) {
    return transact('readwrite', (store) => store.delete(`pending:${id}`));
  }

  function updatePending(id, changes) {
    return transact('readwrite', (store) => {
      const request = store.get(`pending:${id}`);
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, ...changes });
      };
      return request;
    });
  }

  function readMine() {
    return transact('readonly', (store) => store.get('mine')).then((record) => record?.data || null);
  }

  function saveMine(data) {
    return transact('readwrite', (store) => {
      const request = store.get('mine');
      request.onsuccess = () => {
        const previous = request.result?.data;
        const serverRequests = Array.isArray(data.requests) ? data.requests : [];
        const serverCodes = new Set(serverRequests.map((item) => item.trackingCode));
        const localRequests = (previous?.requests || []).filter((item) =>
          item.localOnly && !serverCodes.has(item.trackingCode)
        );
        store.put({
          key: 'mine',
          data: {
            clientCode: data.clientCode || previous?.clientCode || null,
            requests: [...localRequests, ...serverRequests]
          }
        });
      };
      return request;
    });
  }

  function rememberSentRequest(payload, result) {
    return transact('readwrite', (store) => {
      const request = store.get('mine');
      request.onsuccess = () => {
        const previous = request.result?.data || { clientCode: null, requests: [] };
        const sent = {
          trackingCode: result.trackingCode,
          service: payload.service,
          status: 'pending',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          localOnly: true
        };
        const requests = (previous.requests || []).filter((item) => item.trackingCode !== sent.trackingCode);
        requests.unshift(sent);
        store.put({
          key: 'mine',
          data: { clientCode: result.clientCode || previous.clientCode || null, requests }
        });
      };
      return request;
    });
  }

  function flushPending(send) {
    if (flushInProgress) return flushInProgress;
    flushInProgress = runFlush(send).finally(() => { flushInProgress = null; });
    return flushInProgress;
  }

  async function runFlush(send) {
    const records = await listPending();
    const completed = [];
    const blocked = [];
    for (const record of records) {
      if (record.state === 'blocked') {
        blocked.push(record);
        continue;
      }
      try {
        const result = await send(record.payload, record.id);
        await rememberSentRequest(record.payload, result);
        await removePending(record.id);
        completed.push({ id: record.id, result });
      } catch (error) {
        const permanent = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 && error.status !== 429;
        const updated = {
          state: permanent ? 'blocked' : 'queued',
          lastError: error.message || 'Envoi en attente de connexion.'
        };
        await updatePending(record.id, updated);
        if (permanent) {
          blocked.push({ ...record, ...updated });
          continue;
        }
        error.syncPending = true;
        throw error;
      }
    }
    return { completed, blocked };
  }

  async function registerBackgroundSync() {
    if (!root.navigator?.serviceWorker) return;
    const registration = await root.navigator.serviceWorker.getRegistration();
    if (registration?.sync) await registration.sync.register('nts-request-sync');
  }

  root.NTSOfflineRequests = Object.freeze({
    createId,
    enqueue,
    listPending,
    removePending,
    updatePending,
    readMine,
    saveMine,
    flushPending,
    registerBackgroundSync
  });
})();
