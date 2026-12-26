/** Manual braking overrides both held gas and automatic acceleration. */
export function resolvePedals(
  autoAccel: boolean,
  gasHeld: boolean,
  brakeHeld: boolean,
  analogGas: number,
  analogBrake: number,
) {
  const brake = brakeHeld ? 1 : analogBrake;
  const throttle = brake >= 0.2 ? 0 : autoAccel || gasHeld ? 1 : analogGas;
  return { throttle, brake };
}
