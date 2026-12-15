export type Coordinates = { latitude: number; longitude: number };

export type WarehouseCandidate = {
  locationId: string;
  coordinates: Coordinates;
  available: ReadonlyMap<string, number>;
};

const validCoordinates = ({ latitude, longitude }: Coordinates) =>
  Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
  Number.isFinite(longitude) && Math.abs(longitude) <= 180;

function distance(origin: Coordinates, destination: Coordinates) {
  const rad = Math.PI / 180;
  const latitudeDelta = (destination.latitude - origin.latitude) * rad;
  const longitudeDelta = (destination.longitude - origin.longitude) * rad;
  const square = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(origin.latitude * rad) * Math.cos(destination.latitude * rad) *
    Math.sin(longitudeDelta / 2) ** 2;
  return 2 * Math.asin(Math.sqrt(Math.min(1, square)));
}

/** Ranks already authorized warehouses using a resolved destination ZIP centroid.
 * Availability must be net of holds, and checkout must recheck it when reserving stock.
 */
export function rankWarehousesForOrder(
  destination: Coordinates,
  lines: readonly { sku: string; quantity: number }[],
  eligibleWarehouses: readonly WarehouseCandidate[],
): string[] {
  if (!validCoordinates(destination) || lines.length === 0) return [];
  const required = new Map<string, number>();
  for (const { sku, quantity } of lines) {
    if (!sku.trim() || !Number.isSafeInteger(quantity) || quantity < 1) return [];
    const total = (required.get(sku) ?? 0) + quantity;
    if (!Number.isSafeInteger(total)) return [];
    required.set(sku, total);
  }

  return eligibleWarehouses.flatMap(({ locationId, coordinates, available }) => {
    if (!validCoordinates(coordinates)) return [];
    for (const [sku, quantity] of required) {
      const capacity = available.get(sku);
      if (capacity === undefined || !Number.isSafeInteger(capacity) || capacity < quantity) return [];
    }
    return [{ locationId, distance: distance(destination, coordinates) }];
  }).sort((a, b) => a.distance - b.distance || (a.locationId < b.locationId ? -1 : a.locationId > b.locationId ? 1 : 0))
    .map(({ locationId }) => locationId);
}
