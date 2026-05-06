
(function(){
  const statusNodes = {};

  function qs(sel){ return document.querySelector(sel); }
  function qsa(sel){ return Array.from(document.querySelectorAll(sel)); }

  async function unreadCountForUser(sb, user){
    const { data, error } = await sb
      .from('conversation_members')
      .select('conversation_id,last_read_at,conversations(last_message_at)')
      .eq('user_id', user.id);

    if(error || !data) return 0;
    let count = 0;
    data.forEach(row => {
      const lastMsg = row.conversations?.last_message_at ? new Date(row.conversations.last_message_at).getTime() : 0;
      const lastRead = row.last_read_at ? new Date(row.last_read_at).getTime() : 0;
      if(lastMsg && lastMsg > lastRead) count++;
    });
    return count;
  }

  async function loadAccountBountyPreview(sb, user){
    const box = document.getElementById('accountBountyPreview');
    if(!box) return;

    const { data, error } = await sb
      .from('user_bounties')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending:false })
      .limit(5);

    if(error){
      box.innerHTML = `<div class="auth-status error">${error.message}</div>`;
      return;
    }

    if(!data || !data.length){
      box.innerHTML = `<div class="auth-status info">No bounties yet. Open your dashboard to submit your first bounty.</div>`;
      return;
    }

    box.innerHTML = data.map(b => `
      <article class="user-bounty-item">
        <span class="status-badge ${b.status}">${b.status}</span>
        <h3>${b.title}</h3>
        <p>${b.wanted_details || ''}</p>
        <div class="small-help">Category: ${b.category || 'n/a'} • Offer: ${b.offer_type || 'n/a'}</div>
      </article>
    `).join('');
  }

  async function renderAccountHub(sb, user){
    const hub = document.getElementById('accountHub');
    const forms = document.getElementById('accountAuthForms');
    if(!hub || !forms) return;

    let profile = null;
    try{
      profile = await loadProfile(sb, user);
      if(!profile){
        await ensureProfile(sb, user);
        profile = await loadProfile(sb, user);
      }
    }catch(e){}

    forms.classList.add('logged-in-hidden');
    hub.classList.add('show');
    document.body.classList.add('user-logged-in');

    const username = profile?.username || user.email?.split('@')[0] || 'Collector';
    const title = document.getElementById('accountHubTitle');
    const sub = document.getElementById('accountHubSub');

    if(title) title.textContent = `Welcome back, ${username}.`;
    if(sub) sub.textContent = `Logged in as ${user.email}. Your tools, bounties, and messages are ready.`;

    const adminCard = document.getElementById('adminToolCard');
    if(adminCard && profile?.is_admin) adminCard.style.display = '';

    const msgCount = document.getElementById('accountMessageCount');
    if(msgCount){
      const count = await unreadCountForUser(sb, user);
      msgCount.textContent = count ? `(${count} unread)` : '';
    }

    const logout = document.getElementById('accountLogoutBtn');
    if(logout){
      logout.addEventListener('click', async () => {
        await sb.auth.signOut();
        window.location.href = 'auth.html';
      });
    }

    await loadAccountBountyPreview(sb, user);
  }


  function setStatus(id, msg, type='info'){
    let el = statusNodes[id] || document.getElementById(id);
    if(!el) return;
    el.textContent = msg;
    el.className = 'auth-status ' + type;
  }

  function isConfigured(){
    return window.REVNRIP_SUPABASE_URL && !window.REVNRIP_SUPABASE_URL.includes('YOUR_SUPABASE') &&
           window.REVNRIP_SUPABASE_ANON_KEY && !window.REVNRIP_SUPABASE_ANON_KEY.includes('YOUR_SUPABASE');
  }

  function client(){
    if(!isConfigured()) return null;
    return window.supabase.createClient(window.REVNRIP_SUPABASE_URL, window.REVNRIP_SUPABASE_ANON_KEY);
  }

  function slugify(text){
    return String(text || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'bounty';
  }

  async function currentUser(sb){
    const { data } = await sb.auth.getUser();
    return data.user || null;
  }

  async function loadProfile(sb, user){
    const { data, error } = await sb
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    if(error) throw error;
    return data;
  }

  async function ensureProfile(sb, user, username){
    const payload = {
      id: user.id,
      email: user.email,
      username: username || user.user_metadata?.username || user.email?.split('@')[0] || 'collector'
    };
    const { error } = await sb.from('profiles').upsert(payload, { onConflict:'id' });
    if(error) throw error;
  }

  async function initAuthPage(){
    const sb = client();
    if(!sb){
      setStatus('loginStatus', 'Supabase is not configured yet. Add your URL and anon key in supabase-config.js.', 'error');
      setStatus('registerStatus', 'Supabase is not configured yet. Add your URL and anon key in supabase-config.js.', 'error');
      return;
    }

    const user = await currentUser(sb);
    if(user){
      await renderAccountHub(sb, user);
      return;
    }

    qs('#registerForm')?.addEventListener('submit', async (event)=>{
      event.preventDefault();
      const form = event.currentTarget;
      const email = form.email.value.trim();
      const password = form.password.value;
      const username = form.username.value.trim();

      setStatus('registerStatus', 'Creating account...', 'info');

      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: { data: { username } }
      });

      if(error){
        setStatus('registerStatus', error.message, 'error');
        return;
      }

      if(data.user){
        try{ await ensureProfile(sb, data.user, username); }catch(e){}
      }

      setStatus('registerStatus', 'Account created. Check your email if confirmation is required, then log in.', 'success');
    });

    qs('#loginForm')?.addEventListener('submit', async (event)=>{
      event.preventDefault();
      const form = event.currentTarget;
      setStatus('loginStatus', 'Logging in...', 'info');
      const { error } = await sb.auth.signInWithPassword({
        email: form.email.value.trim(),
        password: form.password.value
      });
      if(error){
        setStatus('loginStatus', error.message, 'error');
        return;
      }
      window.location.href = new URLSearchParams(window.location.search).get('return') || 'auth.html';
    });
  }

  async function initDashboard(){
    const sb = client();
    if(!sb){
      setStatus('dashboardStatus', 'Supabase is not configured yet. Add your URL and anon key in supabase-config.js.', 'error');
      return;
    }

    const user = await currentUser(sb);
    if(!user){
      window.location.href = 'auth.html';
      return;
    }

    let profile = await loadProfile(sb, user);
    if(!profile){
      await ensureProfile(sb, user);
      profile = await loadProfile(sb, user);
    }

    qs('#profileBox').innerHTML = `
      <div class="profile-card">
        <span class="eyebrow">Collector Profile</span>
        <h2>${profile.username || 'Collector'}</h2>
        <p>${profile.email || user.email}</p>
        <div class="small-help">Profile ID: ${profile.id}</div>
        ${profile.is_admin ? '<div class="auth-status success">Admin access enabled. <a href="admin.html" style="text-decoration:underline">Open Admin</a></div>' : ''}
      </div>
    `;

    qs('#logoutBtn')?.addEventListener('click', async ()=>{
      await sb.auth.signOut();
      window.location.href = 'auth.html';
    });

    qs('#bountyForm')?.addEventListener('submit', async (event)=>{
      event.preventDefault();
      const form = event.currentTarget;
      const title = form.title.value.trim();
      const slug = slugify(title) + '-' + Date.now().toString(36);

      setStatus('dashboardStatus', 'Submitting bounty...', 'info');

      const payload = {
        user_id: user.id,
        title,
        slug,
        category: form.category.value,
        wanted_details: form.wanted_details.value,
        offer_type: form.offer_type.value,
        condition_wanted: form.condition_wanted.value,
        budget_range: form.budget_range.value,
        contact_preference: form.contact_preference.value,
        notes: form.notes.value,
        status: 'pending'
      };

      const { error } = await sb.from('user_bounties').insert(payload);
      if(error){
        setStatus('dashboardStatus', error.message, 'error');
        return;
      }

      form.reset();
      setStatus('dashboardStatus', 'Bounty submitted. It will show publicly once approved.', 'success');
      loadMyBounties(sb, user);
    });

    await loadMyBounties(sb, user);
  }

  async function loadMyBounties(sb, user){
    const box = qs('#myBounties');
    if(!box) return;

    const { data, error } = await sb
      .from('user_bounties')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending:false });

    if(error){
      box.innerHTML = `<div class="auth-status error">${error.message}</div>`;
      return;
    }

    if(!data.length){
      box.innerHTML = `<div class="auth-status info">No bounties submitted yet.</div>`;
      return;
    }

    box.innerHTML = data.map(b => `
      <article class="user-bounty-item">
        <span class="status-badge ${b.status}">${b.status}</span>
        <h3>${b.title}</h3>
        <p>${b.wanted_details || ''}</p>
        <div class="small-help">Category: ${b.category || 'n/a'} • Offer: ${b.offer_type || 'n/a'}</div>
        ${b.status === 'approved' ? `<div class="small-help">Public link: <a href="bounty.html#user-${b.slug}" style="text-decoration:underline">bounty.html#user-${b.slug}</a></div>` : ''}
      </article>
    `).join('');
  }

  async function initAdmin(){
    const sb = client();
    if(!sb){
      setStatus('adminStatus', 'Supabase is not configured yet. Add your URL and anon key in supabase-config.js.', 'error');
      return;
    }

    const user = await currentUser(sb);
    if(!user){
      window.location.href = 'auth.html';
      return;
    }

    const profile = await loadProfile(sb, user);
    if(!profile?.is_admin){
      setStatus('adminStatus', 'Admin access is not enabled for this account.', 'error');
      return;
    }

    setStatus('adminStatus', 'Admin mode loaded.', 'success');
    loadAdminBounties(sb);
  }

  async function loadAdminBounties(sb){
    const box = document.getElementById('adminBounties');
    if(!box) return;

    const { data: bounties, error } = await sb
      .from('user_bounties')
      .select('*')
      .order('created_at', { ascending:false });

    if(error){
      box.innerHTML = `<div class="auth-status error">${error.message}</div>`;
      return;
    }

    if(!bounties || !bounties.length){
      box.innerHTML = `<div class="auth-status info">No user bounties yet.</div>`;
      return;
    }

    const userIds = [...new Set(bounties.map(b => b.user_id).filter(Boolean))];

    let profileMap = {};
    if(userIds.length){
      const { data: profiles, error: profileError } = await sb
        .from('profiles')
        .select('id,username,email')
        .in('id', userIds);

      if(!profileError && profiles){
        profiles.forEach(profile => {
          profileMap[profile.id] = profile;
        });
      }
    }

    box.innerHTML = bounties.map(b => {
      const profile = profileMap[b.user_id] || {};
      return `
        <article class="user-bounty-item" data-bounty-id="${b.id}">
          <span class="status-badge ${b.status}">${b.status}</span>
          <h3>${b.title}</h3>
          <p>${b.wanted_details || ''}</p>
          <div class="small-help">Posted by: @${profile.username || 'collector'} • ${profile.email || 'email unavailable'}</div>
          <div class="small-help">Category: ${b.category || 'n/a'} • Offer: ${b.offer_type || 'n/a'} • Budget: ${b.budget_range || 'n/a'}</div>
          <div class="admin-controls">
            <button class="btn approve-btn" type="button" data-id="${b.id}">Approve</button>
            <button class="btn secondary reject-btn" type="button" data-id="${b.id}">Reject</button>
            <button class="btn secondary pending-btn" type="button" data-id="${b.id}">Pending</button>
          </div>
        </article>
      `;
    }).join('');

    document.querySelectorAll('.approve-btn').forEach(btn => btn.addEventListener('click', ()=> updateBountyStatus(sb, btn.dataset.id, 'approved')));
    document.querySelectorAll('.reject-btn').forEach(btn => btn.addEventListener('click', ()=> updateBountyStatus(sb, btn.dataset.id, 'rejected')));
    document.querySelectorAll('.pending-btn').forEach(btn => btn.addEventListener('click', ()=> updateBountyStatus(sb, btn.dataset.id, 'pending')));
  }

  async function updateBountyStatus(sb, id, status){
    const { error } = await sb.from('user_bounties').update({ status }).eq('id', id);
    if(error){
      setStatus('adminStatus', error.message, 'error');
      return;
    }
    setStatus('adminStatus', 'Updated bounty status to ' + status + '.', 'success');
    loadAdminBounties(sb);
  }

  async function initPublicBounties(){
    const mount = qs('#userSubmittedBounties');
    if(!mount) return;

    const sb = client();
    if(!sb){
      mount.innerHTML = `<div class="auth-status info">User-submitted bounties will appear here after Supabase is connected.</div>`;
      return;
    }

    const { data, error } = await sb
      .from('user_bounties_public')
      .select('*')
      .order('created_at', { ascending:false });

    if(error){
      mount.innerHTML = `<div class="auth-status error">${error.message}</div>`;
      return;
    }

    if(!data.length){
      mount.innerHTML = `<div class="auth-status info">No approved community bounties yet.</div>`;
      return;
    }

    mount.innerHTML = data.map(b => `
      <article class="public-bounty-card" id="user-${b.slug}">
        <span class="status-badge approved">Community Bounty</span>
        <h3>${b.title}</h3>
        <p>${b.wanted_details || ''}</p>
        <div class="small-help">Posted by: @${b.username || 'collector'} • Category: ${b.category || 'n/a'} • Offer: ${b.offer_type || 'n/a'}</div>
        <div class="public-bounty-actions">
          <button class="bounty-response-btn" type="button" data-owner="${b.user_id}" data-bounty-slug="user-${b.slug}" data-bounty-title="${b.title}">I Have This</button>
          <button class="bounty-copy-link-btn" type="button" data-dynamic-bounty-link="user-${b.slug}">Copy Link</button>
        </div>
      </article>
    `).join('');

    qsa('[data-dynamic-bounty-link]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const url = window.location.origin + window.location.pathname + '#' + btn.dataset.dynamicBountyLink;
        try{
          await navigator.clipboard.writeText(url);
          const old = btn.textContent;
          btn.textContent = 'Link Copied';
          setTimeout(()=> btn.textContent = old, 1400);
        }catch(e){
          window.prompt('Copy this bounty link:', url);
        }
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const page = document.body.dataset.page;
    if(page === 'auth') initAuthPage();
    if(page === 'dashboard') initDashboard();
    if(page === 'admin') initAdmin();
    initPublicBounties();
  });
})();
