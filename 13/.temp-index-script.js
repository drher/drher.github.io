
    // GitHub Pages 使用時，將此值改成 GAS Web App 的 /exec 網址。
    // 由 GAS 直接開啟本頁時，不需要修改。
    const GAS_EXEC_URL = '';
    const DEPLOYED_GAS_EXEC_URL = '<?= GAS_EXEC_URL ?>';
    const SLOT_DEFINITIONS = [
      '09:00', '10:00', '11:00', '12:00', '13:00', '14:00',
      '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'
    ].map((id) => ({
      id,
      name: `${id}–${String(Number(id.split(':')[0]) + 1).padStart(2, '0')}:00`
    }));
    const DAY_NAMES = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];

    const state = {
      user: readUser(),
      weekStart: startOfWeek(new Date()),
      booked: {},
      loading: false
    };

    const elements = {
      loginView: document.getElementById('loginView'),
      bookingView: document.getElementById('bookingView'),
      adminView: document.getElementById('adminView'),
      calendarGrid: document.getElementById('calendarGrid'),
      weekLabel: document.getElementById('weekLabel'),
      bookingNotice: document.getElementById('bookingNotice'),
      adminDialog: document.getElementById('adminDialog')
    };

    function readUser() {
      try {
        return JSON.parse(sessionStorage.getItem('reservationUser') || 'null');
      } catch (error) {
        sessionStorage.removeItem('reservationUser');
        return null;
      }
    }

    function saveUser(user) {
      sessionStorage.setItem('reservationUser', JSON.stringify(user));
      state.user = user;
    }

    function startOfWeek(date) {
      const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
      const offset = (result.getDay() + 6) % 7;
      result.setDate(result.getDate() - offset);
      return result;
    }

    function addDays(date, amount) {
      const result = new Date(date);
      result.setDate(result.getDate() + amount);
      return result;
    }

    function dateKey(date) {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }

    function endpoint(action) {
      const deployedUrl = DEPLOYED_GAS_EXEC_URL.startsWith('https://') ? DEPLOYED_GAS_EXEC_URL : '';
      const base = GAS_EXEC_URL || deployedUrl || window.location.href.split('?')[0];
      if (!base || base.startsWith('file:')) {
        throw new Error('請先將 GAS_EXEC_URL 設定為已部署的 Web App 網址。');
      }
      const url = new URL(base, window.location.href);
      if (action) url.searchParams.set('action', action);
      return url.toString();
    }

    async function getJson(action, parameters = {}) {
      const url = new URL(endpoint(action));
      Object.entries(parameters).forEach(([key, value]) => url.searchParams.set(key, value));
      const response = await fetch(url.toString());
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.message || '伺服器發生錯誤。');
      return data;
    }

    async function postJson(payload) {
      const response = await fetch(endpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.message || '伺服器發生錯誤。');
      return data;
    }

    function showBookingNotice(message, kind = '') {
      elements.bookingNotice.textContent = message;
      elements.bookingNotice.className = `notice show ${kind}`.trim();
    }

    function renderCalendar() {
      const end = addDays(state.weekStart, 6);
      elements.weekLabel.textContent =
        `${state.weekStart.getMonth() + 1}/${state.weekStart.getDate()} – ${end.getMonth() + 1}/${end.getDate()}`;
      elements.calendarGrid.innerHTML = '';
      const today = dateKey(new Date());

      for (let index = 0; index < 7; index += 1) {
        const date = addDays(state.weekStart, index);
        const key = dateKey(date);
        const day = document.createElement('article');
        day.className = `day${key === today ? ' today' : ''}`;
        const head = document.createElement('div');
        head.className = 'day-head';
        head.innerHTML = `<div class="day-name">${DAY_NAMES[index]}</div><div class="day-date">${date.getMonth() + 1}/${date.getDate()}</div>`;
        const slots = document.createElement('div');
        slots.className = 'slots';
        const expired = key < today;
        const select = document.createElement('select');
        select.className = 'hour-select';
        select.setAttribute('aria-label', `${DAY_NAMES[index]} 預約時段`);
        select.disabled = expired || state.loading;
        select.innerHTML = '<option value="">請選擇時段</option>';

        SLOT_DEFINITIONS.forEach((slot) => {
          const booked = Boolean(state.booked[`${key}|${slot.id}`]);
          const option = document.createElement('option');
          option.value = slot.id;
          option.textContent = `${slot.name}${booked ? '（已預約）' : ''}`;
          option.disabled = booked || expired;
          select.appendChild(option);
        });

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'reserve-slot-button';
        button.textContent = expired ? '已過期' : '預約';
        button.disabled = expired || state.loading || !select.value;
        button.addEventListener('click', () => {
          const slot = SLOT_DEFINITIONS.find((item) => item.id === select.value);
          if (!slot) {
            showBookingNotice('請先選擇預約時段。', 'error');
            select.focus();
            return;
          }
          reserve(key, slot);
        });
        select.addEventListener('change', () => {
          button.disabled = expired || state.loading || !select.value;
        });
        slots.append(select, button);

        day.append(head, slots);
        elements.calendarGrid.appendChild(day);
      }
    }

    async function loadAvailability() {
      state.loading = true;
      elements.calendarGrid.setAttribute('aria-busy', 'true');
      renderCalendar();
      try {
        const data = await getJson('availability', { weekStart: dateKey(state.weekStart) });
        state.booked = data.booked;
        showBookingNotice('空檔已更新。');
      } catch (error) {
        state.booked = {};
        showBookingNotice(error.message, 'error');
      } finally {
        state.loading = false;
        elements.calendarGrid.setAttribute('aria-busy', 'false');
        renderCalendar();
      }
    }

    async function reserve(date, slot) {
      const label = `${date} ${slot.name}`;
      if (!confirm(`確認預約 ${label} 嗎？`)) return;
      state.loading = true;
      renderCalendar();
      try {
        const result = await postJson({
          action: 'reserve',
          name: state.user.name,
          phone: state.user.phone,
          date,
          slot: slot.id
        });
        showBookingNotice(
          result.notificationSent ? '預約完成，通知 Email 已送出。' : '預約完成，但通知 Email 暫時未送出；請聯絡管理者確認。',
          'success'
        );
        await loadAvailability();
      } catch (error) {
        showBookingNotice(error.message, 'error');
        await loadAvailability();
      }
    }

    function showBookingView() {
      document.getElementById('userName').textContent = state.user.name;
      document.getElementById('userPhone').textContent = state.user.phone;
      elements.loginView.classList.add('hidden');
      elements.bookingView.classList.remove('hidden');
      loadAvailability();
    }

    function renderChart(container, labels, values) {
      container.innerHTML = '';
      const maximum = Math.max(...values, 1);
      labels.forEach((label, index) => {
        const row = document.createElement('div');
        row.className = 'bar-row';
        row.innerHTML =
          `<span>${label}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(values[index] / maximum * 100)}%"></div></div>` +
          `<strong>${values[index]}</strong>`;
        container.appendChild(row);
      });
    }

    function renderAdmin(data) {
      const slotLabels = SLOT_DEFINITIONS.map((slot) => slot.name);
      const slotValues = SLOT_DEFINITIONS.map((slot) => Number(data.bySlot[slot.id] || 0));
      const popularIndex = slotValues.indexOf(Math.max(...slotValues));
      document.getElementById('totalBookings').textContent = data.bookings.length;
      document.getElementById('totalUsers').textContent = data.uniqueUsers;
      document.getElementById('popularSlot').textContent = data.bookings.length ? `${slotLabels[popularIndex]}時段` : '—';
      renderChart(document.getElementById('slotChart'), slotLabels, slotValues);
      renderChart(
        document.getElementById('dayChart'),
        DAY_NAMES,
        DAY_NAMES.map((_, index) => Number(data.byDay[index] || 0))
      );

      const rows = document.getElementById('bookingRows');
      rows.innerHTML = '';
      data.bookings.forEach((booking) => {
        const slot = SLOT_DEFINITIONS.find((item) => item.id === booking.slot);
        const row = document.createElement('tr');
        [booking.date, slot ? slot.name + '時段' : booking.slot, booking.name, booking.phone, booking.emailStatus]
          .forEach((value) => {
            const cell = document.createElement('td');
            cell.textContent = value;
            row.appendChild(cell);
          });
        rows.appendChild(row);
      });
      if (!data.bookings.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 5;
        cell.textContent = '目前沒有預約資料。';
        row.appendChild(cell);
        rows.appendChild(row);
      }
      elements.adminView.classList.remove('hidden');
      elements.adminView.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    document.getElementById('loginForm').addEventListener('submit', (event) => {
      event.preventDefault();
      const name = document.getElementById('nameInput').value.trim();
      const phone = document.getElementById('phoneInput').value.trim();
      if (!name || !/^09\d{8}$/.test(phone)) {
        alert('請輸入姓名及正確的 10 碼手機號碼。');
        return;
      }
      saveUser({ name, phone });
      showBookingView();
    });

    document.getElementById('logoutButton').addEventListener('click', () => {
      sessionStorage.removeItem('reservationUser');
      state.user = null;
      elements.bookingView.classList.add('hidden');
      elements.loginView.classList.remove('hidden');
    });
    document.getElementById('previousWeek').addEventListener('click', () => {
      state.weekStart = addDays(state.weekStart, -7);
      loadAvailability();
    });
    document.getElementById('nextWeek').addEventListener('click', () => {
      state.weekStart = addDays(state.weekStart, 7);
      loadAvailability();
    });
    document.getElementById('adminButton').addEventListener('click', () => {
      document.getElementById('adminError').classList.remove('show');
      elements.adminDialog.showModal();
    });
    document.getElementById('cancelAdmin').addEventListener('click', () => elements.adminDialog.close());
    document.getElementById('closeAdminButton').addEventListener('click', () => elements.adminView.classList.add('hidden'));
    document.getElementById('adminForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = document.getElementById('adminPassword').value;
      const errorElement = document.getElementById('adminError');
      try {
        const data = await postJson({ action: 'admin', key: password });
        elements.adminDialog.close();
        document.getElementById('adminPassword').value = '';
        renderAdmin(data);
      } catch (error) {
        errorElement.textContent = error.message;
        errorElement.classList.add('show');
      }
    });

    if (state.user) showBookingView();
  
