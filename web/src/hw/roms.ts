/**
 * The option ROMs the machine boots from, as the browser sees them.
 *
 * The BIOS takes a map of absolute path → source text, so the browser can boot
 * the same rig the headless harness boots by handing it the same six committed
 * `.drv` files. Vite inlines them at build time; there is no fetch and no copy
 * of the sources — `content/act1` stays the only copy in the repository.
 */

import legacyGpu from '../../../content/act1/stock/gpu/LegacyGpuDriver.drv?raw';
import netCard from '../../../content/act1/stock/net/NetCardDriver.drv?raw';
import storageController from '../../../content/act1/stock/storage/StorageController.drv?raw';

/** `/sys/drivers/<class>/<module>.drv` → source, for the shipped stock build. */
export function stockRoms(): Map<string, string> {
  return new Map([
    ['/sys/drivers/gpu/LegacyGpuDriver.drv', legacyGpu],
    ['/sys/drivers/net/NetCardDriver.drv', netCard],
    ['/sys/drivers/storage/StorageController.drv', storageController],
  ]);
}
