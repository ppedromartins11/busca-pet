// A região pública é aproximada; o ponto exato não é persistido pelo seletor.
export function approximatePublicRegion(latitude, longitude, { localPresentation = false } = {}) {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new RangeError("Coordenadas inválidas.");
  }
  // A apresentação local usa uma grade de 0,005° (cerca de 500 m).
  // O modo remoto mantém o contrato original de duas casas decimais.
  const round = localPresentation
    ? (value) => Math.round(value * 200) / 200
    : (value) => Number(value.toFixed(2));
  return { latitude: round(latitude), longitude: round(longitude), radius_m: 900 };
}
