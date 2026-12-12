/**
 * 按手机品牌与浏览器 UA 生成精准的「创建桌面快捷方式」权限路径指引
 */

export function detectBrowserLabel(ua: string): string {
  const s = ua || '';
  if (/MicroMessenger/i.test(s)) return '微信';
  if (/EdgA|EdgiOS|Edg\//i.test(s)) return 'Edge 浏览器';
  if (/Quark/i.test(s)) return '夸克浏览器';
  if (/HuaweiBrowser|HBPC/i.test(s)) return '华为浏览器';
  if (/MiuiBrowser|XiaoMi/i.test(s)) return '小米浏览器';
  if (/MQQBrowser/i.test(s)) return 'QQ 浏览器';
  if (/UCBrowser/i.test(s)) return 'UC 浏览器';
  if (/SamsungBrowser/i.test(s)) return '三星浏览器';
  if (/Firefox|FxiOS/i.test(s)) return 'Firefox 浏览器';
  if (/Chrome|CriOS/i.test(s)) return 'Chrome 浏览器';
  if (/Safari/i.test(s)) return 'Safari 浏览器';
  return '当前浏览器';
}

export function getBrandShortcutGuide(ua: string, isIos = false): {
  title: string;
  content: string;
} {
  const s = ua || '';
  const browser = detectBrowserLabel(s);

  if (/MicroMessenger/i.test(s)) {
    return {
      title: '请在浏览器中添加到桌面',
      content:
        '微信内置浏览器不支持直接创建桌面图标。\n请点右上角「···」→「在默认浏览器打开」，再点本按钮或浏览器菜单「添加到主屏幕」即可！'
    };
  }

  if (isIos || /iPhone|iPad|iPod/i.test(s)) {
    return {
      title: 'iPhone / iPad 添加到主屏幕',
      content:
        '请使用 Safari 浏览器打开本页，点击底部中间的「分享（↑）」按钮，往下滑选择「添加到主屏幕」，即可在桌面创建全屏图标。'
    };
  }

  let brandPath = `打开手机「设置 → 应用管理 → ${browser} → 权限管理」，开启「创建桌面快捷方式」。`;

  if (/HUAWEI|HONOR|HarmonyOS|EMUI|MagicOS/i.test(s)) {
    brandPath = `华为 / 荣耀手机：\n打开「设置 → 应用和服务 → 应用管理 → ${browser} → 权限 → 创建桌面快捷方式」，开启开关后再试。`;
  } else if (/Xiaomi|Redmi|MIUI|HyperOS|POCO/i.test(s)) {
    brandPath = `小米 / 红米手机：\n打开「设置 → 应用设置 → 应用管理 → ${browser} → 权限管理 → 桌面快捷方式」，设为「始终允许」后再试。`;
  } else if (/OPPO|OnePlus|realme|ColorOS|HeyTap/i.test(s)) {
    brandPath = `OPPO / 一加手机：\n打开「设置 → 应用 → 应用管理 → ${browser} → 权限管理 → 桌面快捷方式」，开启后再试。`;
  } else if (/vivo|iQOO|OriginOS/i.test(s)) {
    brandPath = `vivo / iQOO 手机：\n打开「设置 → 应用与权限 → 权限管理 → 权限 → 桌面快捷方式」，找到「${browser}」并设为允许。`;
  } else if (/Samsung|SM-/i.test(s)) {
    brandPath = `三星手机：\n安装后的「百宝箱」通常在「应用抽屉（桌面上滑）」中，长按图标即可拖到主屏幕。`;
  }

  return {
    title: '添加到桌面快捷方式指引',
    content: `${brandPath}\n\n💡 也可以先检查桌面最后一页或「应用抽屉」里是否已出现「百宝箱」，或直接下载旁边「Android 安装包」一键上桌面。`
  };
}
