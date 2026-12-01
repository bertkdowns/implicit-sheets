// The demo sheet.

import { setAuxVals, setLastMatch, setSheet, sheet } from './core/state.js';

export const DEMO = {
  A1: { name: 'Pipe · heater · overflow tank (implicit sheet demo)' },
  A3: { name: 'PIPE' },
  A4: { name: 'mdot  mass flow, kg/s', value: 2 },
  A5: { name: 'rho  density, kg/m³', value: 1000 },
  A6: { name: 'mu  viscosity, Pa·s', value: 0.001 },
  A7: { name: 'eps  roughness, m', value: 0.000045 },
  A8: { name: 'L  length, m', value: 100 },
  A9: { name: 'D  diameter, m', value: 0.05 },
  A10: { name: 'Ax  area, m²', formula: 'PI()*D^2/4' },
  A11: { name: 'v  velocity, m/s', formula: 'mdot/(rho*Ax)' },
  A12: { name: 'Re  Reynolds', formula: 'rho*v*D/mu' },
  A13: { name: 'f  friction factor', formula: '(-2*LOG10(eps/(3.7*D) + 2.51/(Re*SQRT(f))))^(-2)', value: 0.02 },
  A14: { name: 'dP  pressure drop, Pa', formula: 'f*(L/D)*rho*v^2/2' },
  A16: { name: 'Try: type 50000 as dP, then free D.' },
  A17: { name: 'f refers to itself (Colebrook): fine here.' },
  B3: { name: 'HEATER' },
  B4: { name: 'cp  J/(kg·K)', value: 4180 },
  B5: { name: 'T_in  °C', value: 20 },
  B6: { name: 'Q  duty, W', value: 250000 },
  B7: { name: 'T_out  °C', formula: 'T_in + Q/(A4*cp)' },
  B9: { name: 'Try: type 60 as T_out.' },
  B10: { name: 'A4 above is an address reference.' },
  C3: { name: 'OVERFLOW TANK' },
  C4: { name: 'q_in  kg/s', value: 5 },
  C5: { name: 'q_cap  kg/s', value: 3 },
  C6: { name: 'q_out  kg/s', formula: 'MIN(q_in, q_cap)' },
  C7: { name: 'q_over  kg/s', formula: 'q_in - q_out' },
  C9: { name: 'MIN becomes a ⊥ pair (POUNCE).' },
  C10: { name: 'Try: type 1 as q_over, free q_in.' },
  D3: { name: 'PIPE SIZING' },
  D4: { name: 'price  $/kWh', value: 0.4 },
  D5: { name: 'hours  h/yr', value: 8000 },
  D6: { name: 'k_pipe  $/yr per m length, m dia', value: 300 },
  D7: { name: 'W  pump power, W', formula: 'mdot/rho*dP' },
  D8: { name: 'opex  $/yr', formula: 'W/1000*hours*price' },
  D9: { name: 'capex  $/yr', formula: 'k_pipe*L*D' },
  D10: { name: 'cost  $/yr', formula: 'capex + opex' },
  D11: { name: 'goal', formula: 'MINIMIZE(cost)' },
  D12: { name: 'vmax', formula: 'v <= 1.5' },
  D14: { name: "Try: type opt 0.01..0.2 in D's formula." },
  D15: { name: 'Then lower price: vmax starts to bind.' },
};
export function loadDemo() {
  setSheet({}); setLastMatch({}); setAuxVals({});
  for (const [k, d] of Object.entries(DEMO)) {
    const c = { name: d.name };
    if (d.formula) { c.formula = d.formula; c.fixed = false; if (d.value != null) c.value = d.value; }
    else if (d.value != null) { c.value = d.value; c.fixed = true; }
    sheet[k] = c;
  }
}
