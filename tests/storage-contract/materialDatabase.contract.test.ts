import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createDesktopRecordEngine } from '../../src/storage-desktop/DesktopRecordEngine';
import { createDesktopMaterialDatabase } from '../../src/materialgen/storage/desktopMaterialDatabase';
import { openMaterialDatabase } from '../../src/materialgen/storage/materialDatabase';
import { createMemoryRecordBridge } from '../support/storageDesktop/memoryRecordBridge';
import { describeMaterialDatabaseContract } from './materialDatabaseContract';

describeMaterialDatabaseContract('browser (fake IndexedDB)', async () => {
  const opened = await openMaterialDatabase(new IDBFactory(), 'material-lab');
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
});

describeMaterialDatabaseContract('desktop (record engine)', async () => createDesktopMaterialDatabase(createDesktopRecordEngine(createMemoryRecordBridge())));
