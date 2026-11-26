export interface AgeResult {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  isValid: boolean;
}

/**
 * Computes exact calendar age (Years, Months, Days) between DOB and target circular date.
 */
export function calculateExactAge(dobStr: string, targetStr: string): AgeResult {
  if (!dobStr || !targetStr) {
    return { years: 0, months: 0, days: 0, totalDays: 0, isValid: false };
  }
  const dob = new Date(dobStr + 'T00:00:00');
  const target = new Date(targetStr + 'T00:00:00');

  if (isNaN(dob.getTime()) || isNaN(target.getTime()) || target < dob) {
    return { years: 0, months: 0, days: 0, totalDays: 0, isValid: false };
  }

  let years = target.getFullYear() - dob.getFullYear();
  let months = target.getMonth() - dob.getMonth();
  let days = target.getDate() - dob.getDate();

  if (days < 0) {
    months -= 1;
    // Days in the previous month relative to target
    const prevMonthLastDay = new Date(target.getFullYear(), target.getMonth(), 0).getDate();
    days += prevMonthLastDay;
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const totalDays = Math.round((target.getTime() - dob.getTime()) / (1000 * 60 * 60 * 24));
  return { years, months, days, totalDays, isValid: true };
}

const EN_ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const EN_TENS = [
  '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety',
];

function twoDigitsEn(n: number): string {
  if (n === 0) return '';
  if (n < 20) return EN_ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${EN_TENS[t]} ${EN_ONES[o]}` : EN_TENS[t];
}

function threeDigitsEn(n: number): string {
  if (n === 0) return '';
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(`${EN_ONES[h]} Hundred`);
  if (rem > 0) parts.push(twoDigitsEn(rem));
  return parts.join(' ');
}

function integerToSouthAsianEnglish(num: number): string {
  if (num === 0) return 'Zero';
  const parts: string[] = [];

  const crore = Math.floor(num / 10000000);
  let rem = num % 10000000;
  if (crore > 0) {
    parts.push(`${integerToSouthAsianEnglish(crore)} Crore`);
  }

  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  if (lakh > 0) {
    parts.push(`${twoDigitsEn(lakh)} Lakh`);
  }

  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  if (thousand > 0) {
    parts.push(`${twoDigitsEn(thousand)} Thousand`);
  }

  if (rem > 0) {
    parts.push(threeDigitsEn(rem));
  }

  return parts.join(' ').trim();
}

const BN_0_TO_99: string[] = [
  'শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়',
  'দশ', 'এগারো', 'বারো', 'তেরো', 'চৌদ্দ', 'পনেরো', 'ষোলো', 'সতেরো', 'আঠারো', 'উনিশ',
  'বিশ', 'একুশ', 'বাইশ', 'তেইশ', 'চব্বিশ', 'পঁচিশ', 'ছাব্বিশ', 'সাতাশ', 'আটাশ', 'উনত্রিশ',
  'ত্রিশ', 'একত্রিশ', 'বত্রিশ', 'তেত্রিশ', 'চৌত্রিশ', 'পঁয়ত্রিশ', 'ছত্রিশ', 'সাঁইত্রিশ', 'আটত্রিশ', 'উনচল্লিশ',
  'চল্লিশ', 'একচল্লিশ', 'বিয়াল্লিশ', 'তেতাল্লিশ', 'চুয়াল্লিশ', 'পঁয়তাল্লিশ', 'ছেচল্লিশ', 'সাতচল্লিশ', 'আটচল্লিশ', 'উনপঞ্চাশ',
  'পঞ্চাশ', 'একান্ন', 'বায়ান্ন', 'তিপ্পান্ন', 'চুয়ান্ন', 'পঞ্চান্ন', 'ছাপ্পান্ন', 'সাতান্ন', 'আটান্ন', 'উনষাট',
  'ষাট', 'একষট্টি', 'বাষট্টি', 'তেষট্টি', 'চৌষট্টি', 'পঁয়ষট্টি', 'ছেষট্টি', 'সাতষট্টি', 'আটষট্টি', 'উনসত্তর',
  'সত্তর', 'একাত্তর', 'বাহাত্তর', 'তিয়াত্তর', 'চুয়াত্তর', 'পঁচাত্তর', 'ছিয়াত্তর', 'সাতাত্তর', 'আটাত্তর', 'উনআশি',
  'আশি', 'একাশি', 'বিরাশি', 'তিরাশি', 'চুরাশি', 'পঁচাশি', 'ছিয়াশি', 'সাতাশি', 'আটাশি', 'উননব্বই',
  'নব্বই', 'একানব্বই', 'বিরানব্বই', 'তিরানব্বই', 'চুরানব্বই', 'পঁচানব্বই', 'ছিয়ানব্বই', 'সাতানব্বই', 'আটানব্বই', 'নিরানব্বই',
];

function integerToBengaliWords(num: number): string {
  if (num === 0) return 'শূন্য';
  const parts: string[] = [];

  const crore = Math.floor(num / 10000000);
  let rem = num % 10000000;
  if (crore > 0) {
    parts.push(`${integerToBengaliWords(crore)} কোটি`);
  }

  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  if (lakh > 0) {
    parts.push(`${BN_0_TO_99[lakh]} লক্ষ`);
  }

  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  if (thousand > 0) {
    parts.push(`${BN_0_TO_99[thousand]} হাজার`);
  }

  const hundred = Math.floor(rem / 100);
  rem %= 100;
  if (hundred > 0) {
    parts.push(`${BN_0_TO_99[hundred]} শত`);
  }

  if (rem > 0) {
    parts.push(BN_0_TO_99[rem]);
  }

  return parts.join(' ').trim();
}

export function formatTakaInWords(amountInput: string | number): {
  english: string;
  bengali: string;
  formattedBDT: string;
} {
  const numeric = typeof amountInput === 'number' ? amountInput : parseFloat(String(amountInput).replace(/,/g, ''));
  if (isNaN(numeric) || numeric < 0 || numeric > 999999999999.99) {
    return {
      english: 'Enter a valid positive BDT amount',
      bengali: 'সঠিক টাকার পরিমাণ লিখুন',
      formattedBDT: '৳ 0.00',
    };
  }

  const rounded = Math.round(numeric * 100) / 100;
  const taka = Math.floor(rounded);
  const paisa = Math.round((rounded - taka) * 100);

  let english = `${integerToSouthAsianEnglish(taka)} Taka`;
  if (paisa > 0) {
    english += ` and ${twoDigitsEn(paisa)} Paisa`;
  }
  english += ' Only';

  let bengali = `${integerToBengaliWords(taka)} টাকা`;
  if (paisa > 0) {
    bengali += ` ${BN_0_TO_99[paisa]} পয়সা`;
  }
  bengali += ' মাত্র';

  // South Asian comma grouping (e.g., 12,34,567.00)
  const [intStr, decStr] = rounded.toFixed(2).split('.');
  let formattedInt = intStr;
  if (intStr.length > 3) {
    const last3 = intStr.slice(-3);
    const rest = intStr.slice(0, -3);
    formattedInt = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
  }

  return {
    english,
    bengali,
    formattedBDT: `৳ ${formattedInt}.${decStr}`,
  };
}
