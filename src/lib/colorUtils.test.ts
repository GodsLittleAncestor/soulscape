/**
 * colorUtils 测试
 */
import { hexToHsl, adjustBrightness, generateRandomThemeColor } from './colorUtils';

function assert(condition: boolean, msg: string) {
  if (!condition) throw new Error(`FAIL: ${msg}`);
}

// hexToHsl
const white = hexToHsl('#ffffff');
assert(white.l === 100, '白色亮度应为 100');
assert(white.s === 0, '白色饱和度应为 0');

const black = hexToHsl('#000000');
assert(black.l === 0, '黑色亮度应为 0');

const red = hexToHsl('#ff0000');
assert(red.h === 0, '红色色相应为 0');
assert(red.s === 100, '红色饱和度应为 100');

// 3-digit hex
const shortHex = hexToHsl('#f00');
assert(shortHex.h === 0, '短格式红色色相');

// adjustBrightness
const lightened = adjustBrightness('#000000', 50);
assert(lightened.includes('50%'), '亮度调整');

// generateRandomThemeColor
const colors = generateRandomThemeColor();
assert(typeof colors.primary === 'string', '生成主色');
assert(typeof colors.accent === 'string', '生成强调色');
assert(colors.primary !== colors.accent, '主色和强调色应不同');

console.log('colorUtils 测试全部通过 ✓');
