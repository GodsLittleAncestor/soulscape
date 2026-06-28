/**
 * validate 工具函数测试
 * 测试后端输入验证规则的边界情况
 */

// 模拟 validate 函数（与 local-server.mjs 逻辑一致）
function validate(obj: Record<string, any>, rules: Record<string, Array<Record<string, any>>>): string | null {
  for (const [field, checks] of Object.entries(rules)) {
    const val = obj[field];
    for (const check of checks) {
      if (check.required && (val === undefined || val === null || String(val).trim() === '')) {
        return check.message || `${field} 为必填项`;
      }
      if (check.minLength && typeof val === 'string' && val.trim().length < check.minLength) {
        return check.message || `${field} 至少需要 ${check.minLength} 个字符`;
      }
      if (check.maxLength && typeof val === 'string' && val.length > check.maxLength) {
        return check.message || `${field} 不能超过 ${check.maxLength} 个字符`;
      }
      if (check.pattern && typeof val === 'string' && !check.pattern.test(val)) {
        return check.message || `${field} 格式不正确`;
      }
    }
  }
  return null;
}

const AUTH_RULES = {
  username: [
    { required: true, message: '请输入用户名' },
    { minLength: 2, message: '用户名至少 2 个字符' },
    { maxLength: 20, message: '用户名不能超过 20 个字符' },
    { pattern: /^[a-zA-Z0-9_一-龥]+$/, message: '用户名只能包含中英文、数字和下划线' },
  ],
  password: [
    { required: true, message: '请输入密码' },
    { minLength: 6, message: '密码至少 6 个字符' },
    { maxLength: 64, message: '密码不能超过 64 个字符' },
  ],
};

// 测试用例
function test(name: string, fn: () => boolean) {
  const pass = fn();
  console.log(`${pass ? '✓' : '✗'} ${name}`);
  if (!pass) throw new Error(`Test failed: ${name}`);
}

// 必填验证
test('空对象应返回必填错误', () => {
  return validate({}, AUTH_RULES) === '请输入用户名';
});

test('空字符串应返回必填错误', () => {
  return validate({ username: '', password: '123456' }, AUTH_RULES) === '请输入用户名';
});

// 长度验证
test('用户名少于 2 个字符应报错', () => {
  return validate({ username: 'a', password: '123456' }, AUTH_RULES) === '用户名至少 2 个字符';
});

test('用户名超过 20 个字符应报错', () => {
  return validate({ username: 'a'.repeat(21), password: '123456' }, AUTH_RULES) === '用户名不能超过 20 个字符';
});

test('密码少于 6 个字符应报错', () => {
  return validate({ username: 'test', password: '12345' }, AUTH_RULES) === '密码至少 6 个字符';
});

// 格式验证
test('用户名包含特殊字符应报错', () => {
  return validate({ username: 'test@user', password: '123456' }, AUTH_RULES) === '用户名只能包含中英文、数字和下划线';
});

test('中英文数字下划线用户名应通过', () => {
  return validate({ username: 'test_用户123', password: '123456' }, AUTH_RULES) === null;
});

// 合法输入
test('合法输入应返回 null（无错误）', () => {
  return validate({ username: 'testuser', password: '123456' }, AUTH_RULES) === null;
});

console.log('\nvalidate 测试全部通过 ✓');
