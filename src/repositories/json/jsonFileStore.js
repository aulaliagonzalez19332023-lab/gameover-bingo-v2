'use strict';

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

/**
 * Almacén de archivo JSON con escritura atómica:
 * 1. Escribe el contenido completo en un archivo temporal de la misma carpeta.
 * 2. Sincroniza a disco (fsync).
 * 3. Renombra el temporal sobre el archivo final (operación atómica en el sistema de archivos).
 *
 * Las lecturas siempre van al disco, así el precio y las reservas se leen
 * desde la persistencia y no desde una copia en memoria.
 * Las escrituras se serializan con una cola en proceso para evitar condiciones
 * de carrera entre peticiones concurrentes.
 */
class JsonFileStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.queue = Promise.resolve();
  }

  async readDocument() {
    let raw;
    try {
      raw = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') {
        return { version: 1, settings: null, boards: [] };
      }
      throw error;
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error(`El archivo de datos ${this.filePath} no contiene JSON válido.`);
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`El archivo de datos ${this.filePath} tiene un formato inesperado.`);
    }

    return {
      version: Number.isInteger(parsed.version) ? parsed.version : 1,
      settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : null,
      boards: Array.isArray(parsed.boards) ? parsed.boards : [],
    };
  }

  async writeDocument(document) {
    const directory = path.dirname(this.filePath);
    await fs.mkdir(directory, { recursive: true });

    const suffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
    const tempPath = `${this.filePath}.${suffix}.tmp`;
    const payload = JSON.stringify(document, null, 2);

    let handle;
    try {
      handle = await fs.open(tempPath, 'w');
      await handle.writeFile(payload, 'utf8');
      await handle.sync();
    } finally {
      if (handle) await handle.close();
    }

    try {
      await fs.rename(tempPath, this.filePath);
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  /**
   * Ejecuta `task` en exclusión mutua dentro del proceso.
   * Si una tarea falla, la siguiente sigue ejecutándose.
   */
  runExclusive(task) {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }
}

module.exports = { JsonFileStore };
