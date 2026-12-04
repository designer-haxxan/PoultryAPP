// Poultry domain constants: categories, rate fields, vaccine programs, weight curve, thresholds.

export const CITIES = ['Lahore', 'Karachi', 'Islamabad / Rawalpindi', 'Faisalabad', 'Multan', 'Gujranwala', 'Sargodha', 'Sialkot',
  'Hyderabad', 'Sukkur', 'Peshawar', 'Quetta', 'Bahawalpur', 'Sahiwal', 'Okara'];

// Sales: `type` drives how the form works. Custom categories use type "other".
export const SALE_TYPES = [
  { id: 'birds', label: 'Live birds', icon: 'bi-egg-fried', hint: 'Sold by weight (kg)' },
  { id: 'eggs', label: 'Eggs', icon: 'bi-egg', hint: 'By peti, tray, dozen or egg' },
  { id: 'litter', label: 'Litter (baradha)', icon: 'bi-bricks', hint: 'Used shed litter' },
  { id: 'bags', label: 'Empty feed bags', icon: 'bi-bag', hint: 'Bags sold' },
  { id: 'chicks', label: 'Chicks', icon: 'bi-emoji-smile', hint: 'Day-old chicks' },
  { id: 'other', label: 'Other', icon: 'bi-three-dots', hint: '' },
];

export const PURCHASE_TYPES = [
  { id: 'feed', label: 'Feed', icon: 'bi-basket2', hint: 'Bags or tons' },
  { id: 'chicks', label: 'Chicks', icon: 'bi-emoji-smile', hint: 'Day-old chicks' },
  { id: 'medicine', label: 'Medicine & vaccine', icon: 'bi-capsule', hint: '' },
  { id: 'fuel', label: 'Diesel / gas', icon: 'bi-fuel-pump', hint: 'Litres' },
  { id: 'litter', label: 'Litter (wood shavings)', icon: 'bi-bricks', hint: 'Bhusa, wood shavings' },
  { id: 'other', label: 'Other', icon: 'bi-three-dots', hint: '' },
];

export const EXPENSE_CATS = ['Salary', 'Electricity', 'Labor', 'Maintenance', 'Transport', 'Farm rent', 'Doctor / vaccination', 'Gas', 'Other'];
export const ASSET_TYPES = ['Diesel stock', 'Feed stock', 'Medicine stock', 'Equipment', 'Generator', 'Other'];
export const ROLE_JOBS = ['Cook', 'Driver', 'Electrician', 'Guard', 'Labour', 'Supervisor', 'Munshi', 'Poultry doctor'];

export const EGG_UNITS = [
  { id: 'egg', label: 'Egg', size: 1 },
  { id: 'dozen', label: 'Dozen', size: 12 },
  { id: 'tray', label: 'Tray (30)', size: 30 },
  { id: 'peti', label: 'Peti (30 dozen)', size: 360 },
];
export const EGG_FIELDS = [
  { id: 'large', label: 'Large', kind: 'grade' },
  { id: 'medium', label: 'Medium', kind: 'grade' },
  { id: 'small', label: 'Small', kind: 'grade' },
  { id: 'cracked', label: 'Cracked', kind: 'defect' },
  { id: 'broken', label: 'Broken', kind: 'defect' },
  { id: 'dirty', label: 'Dirty / soft', kind: 'defect' },
];

// Market rate fields (Rs). `unit` is shown next to the input.
export const RATE_FIELDS = [
  { id: 'broiler', label: 'Broiler live', unit: 'Rs/kg', icon: 'bi-egg-fried', main: true },
  { id: 'whiteEgg', label: 'White egg', unit: 'Rs/dozen', icon: 'bi-egg' },
  { id: 'brownEgg', label: 'Brown egg', unit: 'Rs/dozen', icon: 'bi-egg' },
  { id: 'broilerChick', label: 'Broiler chick', unit: 'Rs/chick', icon: 'bi-emoji-smile' },
  { id: 'brownChick', label: 'Brown layer chick', unit: 'Rs/chick', icon: 'bi-emoji-smile' },
  { id: 'whiteChick', label: 'White layer chick', unit: 'Rs/chick', icon: 'bi-emoji-smile' },
  { id: 'whiteLayer', label: 'White layer (old hen)', unit: 'Rs/kg', icon: 'bi-egg-fried' },
  { id: 'brownLayer', label: 'Brown layer (old hen)', unit: 'Rs/kg', icon: 'bi-egg-fried' },
];

// Typical vaccination programs. Timing differs by hatchery, region and disease pressure, so these are
// editable starting points and the app always tells the user to confirm them with their poultry doctor.
export const VACCINE_PROGRAMS = {
  broiler: [
    { name: 'IB + ND (hatchery / spray)', day: 1, route: 'Spray / eye drop' },
    { name: 'ND (Lasota)', day: 5, route: 'Eye drop' },
    { name: 'IBD (Gumboro) 1st', day: 10, route: 'Drinking water' },
    { name: 'IBD (Gumboro) booster', day: 17, route: 'Drinking water' },
    { name: 'ND (Lasota) booster', day: 21, route: 'Drinking water' },
  ],
  layer: [
    { name: 'Marek + IB + ND (hatchery)', day: 1, route: 'Injection / spray' },
    { name: 'ND + IB', day: 7, route: 'Eye drop' },
    { name: 'IBD (Gumboro) 1st', day: 12, route: 'Drinking water' },
    { name: 'IBD (Gumboro) booster', day: 19, route: 'Drinking water' },
    { name: 'ND + IB', day: 28, route: 'Drinking water' },
    { name: 'Fowl pox', day: 42, route: 'Wing web' },
    { name: 'ND (killed) + IB + EDS', day: 98, route: 'Injection' },
    { name: 'ND + IB booster', day: 112, route: 'Drinking water' },
  ],
};

// Approximate broiler growth curve (grams at day of age), interpolated. The farm's own goal weight scales it.
const CURVE = [[0, 42], [1, 45], [7, 190], [14, 480], [21, 950], [28, 1530], [35, 2190], [42, 2840], [49, 3450], [56, 4000]];
export function curveWeight(day) {
  if (day <= 0) return CURVE[0][1];
  for (let i = 1; i < CURVE.length; i++) {
    const [d1, w1] = CURVE[i]; const [d0, w0] = CURVE[i - 1];
    if (day <= d1) return w0 + ((w1 - w0) * (day - d0)) / (d1 - d0);
  }
  return CURVE[CURVE.length - 1][1];
}
// Goal weight (g) on a given day for a flock whose final goal is `goal` g at `cycleDays`.
export function goalAt(day, goal = 2200, cycleDays = 38) {
  const scale = goal / curveWeight(cycleDays);
  return Math.round(curveWeight(day) * scale);
}

// Alert thresholds
export const MORTALITY = { dailyWarn: 0.5, dailyBad: 1, flockWarn: 5, flockBad: 8 }; // percent
export const DEFAULT_BAG_KG = 50;
