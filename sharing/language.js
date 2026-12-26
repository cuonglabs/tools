/* Shared UI translations. Load once from base.html before page scripts. */
(function () {
  'use strict';
  const lang = {
    vi: {
      caption: 'Bảng điều khiển', plc: 'PLC', database: 'CƠ SỞ DỮ LIỆU', websocket: 'WEBSOCKET',
      checking: 'ĐANG KIỂM TRA...', online: 'TRỰC TUYẾN', offline: 'NGẮT KẾT NỐI', unknown: 'KHÔNG XÁC ĐỊNH',
      auto: 'ĐIỀU KIỆN TỰ ĐỘNG', autoDesc: 'Vận hành và lựa chọn điều kiện tự động',
      manual: 'ĐIỀU KIỆN THỦ CÔNG', manualDesc: 'Vận hành và lựa chọn điều kiện thủ công',
      history: 'LỊCH SỬ', historyDesc: 'Nhật ký nhập liệu và vận hành',
      conditions: 'ĐIỀU KIỆN', conditionsDesc: 'Quy tắc điều kiện sản phẩm',
      explanner: 'EXPLANNER', explannerDesc: 'Định nghĩa Explanner',
      users: 'NGƯỜI DÙNG', usersDesc: 'Danh sách người vận hành và quyền hạn',
      admin: 'QUẢN TRỊ', adminDesc: 'Quản trị hệ thống',
      help: 'TRỢ GIÚP', helpDesc: 'Hướng dẫn hệ thống và vận hành',
      
      conditionListTitle: 'Danh sách điều kiện',
      rows: 'dòng',
      createCondition: 'Tạo điều kiện mới',
      downloadFile: 'Tải tệp xuống',
      searchKeyword: '🔍 Tìm từ khóa',
      selectColumns: 'Chọn cột',
      search: 'Tìm kiếm',
      checkAll: 'Chọn tất cả',
      uncheckAll: 'Bỏ chọn tất cả',
      apply: 'Áp dụng',
      option: 'Tùy chọn',
      editThisCondition: 'Sửa điều kiện này',
      editCondition: 'Sửa điều kiện',
      column: 'Cột',
      currentValue: 'Giá trị hiện tại',
      newValue: 'Giá trị mới',
      change: 'Thay đổi',
      saving: 'Đang lưu...',
      cannotStartCreate: 'Không thể bắt đầu phiên tạo mới',
      cannotStartEdit: 'Không thể bắt đầu phiên chỉnh sửa',
      systemTryAgain: 'Lỗi hệ thống. Vui lòng thử lại.',
      noDataProvided: 'Chưa cung cấp dữ liệu.',
      createdSuccess: 'Tạo thành công.',
      updatedSuccess: 'Cập nhật thành công.',
      operationFailed: 'Thao tác thất bại.',
      networkError: 'Lỗi mạng.',
      languageLabel: 'Ngôn ngữ', login: 'Đăng nhập', changePassword: 'Đổi mật khẩu', adminPanel: 'Bảng quản trị', logout: 'Đăng xuất', menuLoadFailed: 'Không thể tải menu', footerPurpose: 'Quản lý điều kiện sản xuất và vận hành', footerCredit: 'Thiết kế bởi Phòng Kỹ thuật Nhà máy.'
    },
    en: {
      caption: 'Dashboard', plc: 'PLC', database: 'DATABASE', websocket: 'WEBSOCKET',
      checking: 'CHECKING...', online: 'ONLINE', offline: 'OFFLINE', unknown: 'UNKNOWN',
      auto: 'AUTO CONDITION', autoDesc: 'Operation & Selection Condition Automatic',
      manual: 'MANUAL CONDITION', manualDesc: 'Operation & Selection Condition Manual',
      history: 'HISTORY', historyDesc: 'Inputs & Operation Logs',
      conditions: 'CONDITIONS', conditionsDesc: 'Product Condition Rules',
      explanner: 'EXPLANNER', explannerDesc: 'Explanner Definitions',
      users: 'USER', usersDesc: 'Operator & Permission List',
      admin: 'ADMIN', adminDesc: 'System Administration',
      help: 'HELP', helpDesc: 'System Guide & Operation Instructions',
      
      conditionListTitle: 'Condition List',
      rows: 'rows',
      createCondition: 'Create New Condition',
      downloadFile: 'Download file',
      searchKeyword: '🔍 Search keyword',
      selectColumns: 'Select columns',
      search: 'Search',
      checkAll: 'Check all',
      uncheckAll: 'Uncheck all',
      apply: 'Apply',
      option: 'Option',
      editThisCondition: 'Edit This Condition',
      editCondition: 'Edit Condition',
      column: 'Column',
      currentValue: 'Current Value',
      newValue: 'New Value',
      change: 'Change',
      saving: 'Saving...',
      cannotStartCreate: 'Cannot start create session',
      cannotStartEdit: 'Cannot start edit session',
      systemTryAgain: 'System error. Please try again.',
      noDataProvided: 'No data provided.',
      createdSuccess: 'Created successfully.',
      updatedSuccess: 'Updated successfully.',
      operationFailed: 'Operation failed.',
      networkError: 'Network error.',
      languageLabel: 'Language', login: 'Login', changePassword: 'Change Password', adminPanel: 'Admin Panel', logout: 'Logout', menuLoadFailed: 'Failed to load menu', footerPurpose: 'Production Condition Management & Operations', footerCredit: 'Designed by Plant Engineering Department.'
    }
  };
  let currentLang = 'en';
  try { if (localStorage.getItem('language') === 'vi') currentLang = 'vi'; } catch (_) {}
  function getText(key) { return lang[currentLang][key] ?? lang.en[key] ?? key; }
  function applyLanguage(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = getText(el.dataset.i18n); });
    root.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = getText(el.dataset.i18nPlaceholder); });
    root.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = getText(el.dataset.i18nTitle); });
    document.documentElement.lang = currentLang;
    const titleKey = document.body?.dataset.i18nPageTitle;
    if (titleKey) document.title = getText(titleKey);
    root.querySelectorAll('[data-language-select]').forEach(el => { el.value = currentLang; });
    document.dispatchEvent(new CustomEvent('languagechange', { detail: { language: currentLang } }));
  }
  function setLanguage(value) {
    if (value !== 'vi' && value !== 'en') return;
    currentLang = value;
    try { localStorage.setItem('language', value); } catch (_) {}
    applyLanguage();
  }
  window.lang = lang;
  window.getText = getText;
  window.applyLanguage = applyLanguage;
  window.setLanguage = setLanguage;
  window.getCurrentLanguage = () => currentLang;
  function init() {
    document.querySelectorAll('[data-language-select]').forEach(el => {
      el.addEventListener('change', () => setLanguage(el.value));
    });
    applyLanguage();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
