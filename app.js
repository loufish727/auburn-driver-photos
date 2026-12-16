// Every original goes to intake. The office receives a new message from the processor.
const PHOTO_INBOX = 'louie.fisher+auburn@taylormetal.com';
const PENDING_EMAIL_KEY = 'auburn-driver-photo-email-pending-v1';

function normalizeOrderText(value) {
  return value.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00a0\u202f]/g, ' ').trim();
}

const form = document.querySelector('#emailForm');
const workOrderInput = document.querySelector('#workOrder');
const result = document.querySelector('#result');
const palletForm = document.querySelector('#palletForm');
const modePicker = document.querySelector('#modePicker');
const deliveryMode = document.querySelector('#deliveryMode');
const palletMode = document.querySelector('#palletMode');
const defaultEmailButton = document.querySelector('#defaultEmailButton');
const sentPanel = document.querySelector('#sentPanel');
const sentMessage = document.querySelector('#sentMessage');
const startAnotherButton = document.querySelector('#startAnotherButton');
const reopenEmailButton = document.querySelector('#reopenEmailButton');

let lastOpenUrl = '';
let palletSubmitAttempted = false;
let deliverySubmitAttempted = false;

showPendingEmailIfNeeded();

function selectForm(mode) {
  const delivery = mode === 'delivery';
  const pallet = mode === 'pallet';
  form.hidden = !delivery;
  palletForm.hidden = !pallet;
  modePicker.classList.toggle('is-choosing', !delivery && !pallet);
  deliveryMode.setAttribute('aria-pressed', String(delivery));
  palletMode.setAttribute('aria-pressed', String(pallet));
  result.className = 'result';
  result.textContent = '';
  if (pallet) updatePalletFields();
  else if (delivery) updateWorkOrderField();
}

deliveryMode.addEventListener('click', () => selectForm('delivery'));
palletMode.addEventListener('click', () => selectForm('pallet'));

palletForm.addEventListener('submit', (event) => {
  event.preventDefault();
  stagePallet('gmail');
});
document.querySelector('#palletDefaultEmail').addEventListener('click', () => stagePallet('default'));
palletForm.addEventListener('input', updatePalletFields);
workOrderInput.addEventListener('input', updateWorkOrderField);

function markField(controls, hintId, needsAttention, attempted, invalidControls) {
  const hint = document.getElementById(hintId);
  hint.hidden = !needsAttention;
  hint.parentElement.classList.toggle('needs-attention', needsAttention);
  for (const control of controls) {
    const showHint = needsAttention && (!invalidControls || invalidControls.includes(control));
    if (showHint) control.setAttribute('aria-describedby', hintId);
    else control.removeAttribute('aria-describedby');
    if (showHint && attempted) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
  }
}

function updateWorkOrderField() {
  const value = normalizeOrderText(workOrderInput.value);
  markField([workOrderInput], 'workOrderHint', !value, deliverySubmitAttempted);
  return value;
}

function readPalletDetails(elements) {
  const counts = [];
  const invalid = [];
  const lines = [];
  for (const feet of [10, 20, 30]) {
    const field = elements['pallet' + feet];
    counts.push(field);
    const raw = field.value.trim();
    if (!raw) continue;
    const count = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(count)) invalid.push(field);
    else if (count > 0) lines.push(count + ' x ' + feet + ' ft ' + (count === 1 ? 'pallet' : 'pallets'));
  }

  const other = elements.description.value.trim();
  const description = lines.length
    ? lines.join(', ') + (other ? '\nOther: ' + other : '')
    : other;
  const controls = [...counts, elements.description];
  document.getElementById('palletDetailsHint').textContent = invalid.length
    ? 'Use whole numbers of 0 or more for pallet counts.'
    : 'Enter at least one count above 0 or fill in Other.';
  const emptyTarget = elements.outcome.value === 'missed' ? elements.description : counts[0];
  const firstMissing = invalid[0] || (description ? null : emptyTarget);
  markField(controls, 'palletDetailsHint', !!firstMissing, palletSubmitAttempted, invalid.length ? invalid : controls);
  return { description, firstMissing };
}

function updatePalletFields() {
  const { customer, rt, outcome, noRt } = palletForm.elements;
  rt.disabled = noRt.checked;
  rt.required = !noRt.checked;
  if (noRt.checked) rt.value = '';
  const name = customer.value.trim();
  const input = normalizeOrderText(rt.value).toUpperCase().replace(/(\d)([A-Z])$/, '$1-$2');
  const match = input.match(/^(?:RT\s*-?\s*(S)?\s*)?(\d+(?:-[A-Z])?)$/);
  const badRt = !noRt.checked && !match;
  document.getElementById('rtHint').textContent = input
    ? 'Enter RT-12345 or RT-S123456, or check "No RT number available."'
    : 'Enter an RT number or check "No RT number available."';
  markField(outcome, 'outcomeHint', !outcome.value, palletSubmitAttempted);
  markField([customer], 'customerHint', !name, palletSubmitAttempted);
  markField([rt, noRt], 'rtHint', badRt, palletSubmitAttempted);
  const details = readPalletDetails(palletForm.elements);
  return {
    firstMissing: !outcome.value ? outcome[0] : !name ? customer : badRt ? rt : details.firstMissing,
    customer: name, rt: match ? 'RT-' + (match[1] || '') + match[2] : '',
    description: details.description
  };
}

function stagePallet(openMode) {
  palletSubmitAttempted = true;
  const { firstMissing, customer, rt, description } = updatePalletFields();
  if (firstMissing) {
    firstMissing.focus();
    firstMissing.closest('.pallet-section').scrollIntoView({ block: 'center' });
    return;
  }
  const { outcome } = palletForm.elements;

  const draft = buildPalletDraft({
    missed: outcome.value === 'missed', customer, rt,
    description, now: new Date()
  });
  openDraft(openMode, draft, { kind: 'pallet', title: draft.title });
}

function buildPalletDraft({ missed, customer, rt, description, now }) {
  const name = (customer || '').trim();
  if (!name) throw new Error('Enter the customer name.');
  const title = missed ? "Couldn't Pick Up Pallets" : 'Pallet Pickup';
  const date = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const heading = [title, date, name, rt].filter(Boolean).join(' | ');
  // Different stops on the same day must not share a processed Gmail thread.
  const subject = 'Auburn | Pallet Intake ' + crypto.randomUUID() + ' | ' + heading;
  const body = [
    'Pickup outcome: ' + (missed ? "Couldn't pick up" : 'Picked up'),
    'Customer: ' + name, rt && 'RT: ' + rt,
    'Date: ' + date, description && 'Description: ' + description, 'End pallet report.'
  ].filter(Boolean).join('\n');
  return { title: heading, subject, body };
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  stageEmail('gmail');
});

defaultEmailButton.addEventListener('click', () => {
  stageEmail('default');
});

function stageEmail(openMode) {
  result.className = 'result';
  result.textContent = '';

  const formData = new FormData(form);
  deliverySubmitAttempted = true;
  const workOrder = updateWorkOrderField();
  const driverName = String(formData.get('driverName') || '').trim();
  const notes = String(formData.get('notes') || '').trim();

  if (!workOrder) {
    workOrderInput.focus();
    workOrderInput.closest('.field').scrollIntoView({ block: 'center' });
    return;
  }

  const now = new Date();
  const erpOrders = extractErpOrders(workOrder);
  const erpTags = erpOrders.map((order) => `SO[${order}]`);
  const subject = `Auburn WO: ${workOrder} Photos`;
  const body = [
    `Work order: ${workOrder}`,
    driverName ? `Driver: ${driverName}` : '',
    `Date/time: ${now.toLocaleString()}`,
    notes ? `Notes: ${notes}` : '',
    '',
    'Photos attached from phone.',
    '',
    '',
    '',
    '',
    '',
    ...erpTags
  ].filter(Boolean).join('\n');

  openDraft(openMode, { subject, body },
    { kind: 'delivery', workOrder });
}

function openDraft(openMode, { subject, body }, metadata) {
  const pendingEmail = { ...metadata, subject, body, openMode };
  try {
    localStorage.setItem(PENDING_EMAIL_KEY, JSON.stringify(pendingEmail));
  } catch {
    // The email app can still open when the phone disallows local storage.
  }
  showPendingEmail(pendingEmail);
  window.location.href = lastOpenUrl;
}

startAnotherButton.addEventListener('click', () => {
  try { localStorage.removeItem(PENDING_EMAIL_KEY); } catch { /* Storage unavailable. */ }
  lastOpenUrl = '';
  result.className = 'result';
  result.textContent = '';
  sentPanel.hidden = true;
  modePicker.hidden = false;
  form.reset();
  palletForm.reset();
  palletSubmitAttempted = false;
  deliverySubmitAttempted = false;
  selectForm(null);
  deliveryMode.focus();
});

reopenEmailButton.addEventListener('click', () => {
  if (lastOpenUrl) {
    window.location.href = lastOpenUrl;
  }
});

function buildMailto({ subject, body }) {
  const params = new URLSearchParams({
    subject,
    body
  });

  return `mailto:${encodeURIComponent(PHOTO_INBOX)}?${params.toString().replace(/\+/g, '%20')}`;
}

function buildGmailUrl({ subject, body }) {
  const gmailParams = new URLSearchParams({
    to: PHOTO_INBOX,
    su: subject,
    body
  });
  const appParams = new URLSearchParams({
    to: PHOTO_INBOX,
    subject,
    body
  });

  const webQuery = gmailParams.toString().replace(/\+/g, '%20');
  const webGmailUrl = 'https://mail.google.com/mail/?view=cm&fs=1&' + webQuery;

  const appQuery = appParams.toString().replace(/\+/g, '%20');
  if (/Android/i.test(navigator.userAgent)) {
    return `intent://co?${appQuery}#Intent;scheme=mailto;package=com.google.android.gm;S.browser_fallback_url=${encodeURIComponent(webGmailUrl)};end`;
  }

  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    return `googlegmail://co?${appQuery}`;
  }

  return webGmailUrl;
}

function extractErpOrders(value) {
  const text = String(value || '').toUpperCase();
  const orders = new Set();
  const pattern = /\b(CA)-?(S\d{4,6})(?:-([A-Z]))?\b|\b(S|PR|CF|RT)-?(\d{4,6})(?:-([A-Z]))?\b|\b(\d{5,6})(?:-([A-Z]))?\b/g;
  let lastPrefix = '';
  let match = pattern.exec(text);

  while (match) {
    if (match[1]) {
      lastPrefix = 'CA-S';
      const suffix = match[3] ? `-${match[3]}` : '';
      orders.add(`CA-${match[2]}${suffix}`);
    } else if (match[4]) {
      lastPrefix = match[4];
      orders.add(match[0].replace(/[^A-Z0-9-]/g, ''));
    } else if (lastPrefix) {
      const suffix = match[8] ? `-${match[8]}` : '';
      orders.add(`${lastPrefix}${match[7]}${suffix}`);
    } else {
      orders.add(match[0].replace(/[^A-Z0-9-]/g, ''));
    }

    match = pattern.exec(text);
  }

  return [...orders];
}

function showPendingEmailIfNeeded() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(PENDING_EMAIL_KEY));
  } catch {
    return;
  }
  if (typeof saved?.subject !== 'string' || typeof saved.body !== 'string' ||
      !['gmail', 'default'].includes(saved.openMode)) return;
  if ((saved.kind === 'pallet' && saved.title && saved.subject.startsWith('Auburn | Pallet Intake ')) ||
      (saved.kind === 'delivery' && typeof saved.workOrder === 'string' && saved.workOrder &&
       saved.subject === `Auburn WO: ${saved.workOrder} Photos` &&
       saved.body.startsWith(`Work order: ${saved.workOrder}\n`))) {
    showPendingEmail(saved);
  }
}

function showPendingEmail(pendingEmail) {
  // Rebuild from the form text. Old saved URLs or recipient fields could expose the driver.
  const pallet = pendingEmail.kind === 'pallet';
  const draft = {
    subject: pendingEmail.subject,
    body: pendingEmail.body
  };
  lastOpenUrl = pendingEmail.openMode === 'gmail' ? buildGmailUrl(draft) : buildMailto(draft);
  form.hidden = true;
  palletForm.hidden = true;
  modePicker.hidden = true;
  sentPanel.hidden = false;
  result.className = 'result';
  result.textContent = '';
  document.querySelector('#deliveryChecklist').hidden = pallet;
  document.querySelector('#palletChecklist').hidden = !pallet;
  const title = pallet ? pendingEmail.title : 'Work order ' + pendingEmail.workOrder;
  sentMessage.textContent = title + ' is staged for your email app. Only tap Reopen if the draft did not open or you need to retry.';
}
