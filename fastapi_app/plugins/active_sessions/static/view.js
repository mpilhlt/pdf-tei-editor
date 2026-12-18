/**
 * Active Sessions plugin view script.
 *
 * Initializes the DataTable with AJAX data source and handles session
 * removal actions via the plugin sandbox API. Texts are translated with
 * `window.pteI18n` (injected with the sandbox client).
 */

// Requests to /api/plugins/ are authenticated by the plugin session cookie,
// which the server sets when the application opens this page

/** HTML special characters and their entities */
const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * @param {string} text
 * @returns {string} The text with HTML special characters escaped, for element content and attribute values
 */
function escapeHtml(text) {
    return String(text ?? '').replace(/[&<>"']/g, char => HTML_ENTITIES[char]);
}

$(async function () {
    await pteI18n.ready;
    const { t } = pteI18n;

    /**
     * The owner of a session: full name, user name and the access token it was opened with.
     * @param {{fullname: string, username: string, token: string|null}} owner
     * @returns {string}
     */
    function ownerText(owner) {
        return owner.token
            ? t('plugin.active-sessions:owner_token', { name: owner.fullname, username: owner.username, token: owner.token })
            : t('plugin.active-sessions:owner', { name: owner.fullname, username: owner.username });
    }

    const table = $('#sessionsTable').DataTable({
        ajax: {
            url: '/api/plugins/active-sessions/data',
            type: 'GET',
            dataSrc: 'data',
            error: function (xhr, error, thrown) {
                console.error('DataTables AJAX error:', error, thrown);
            },
        },
        columns: [
            { title: t('plugin.active-sessions:columns.session') },
            { title: t('plugin.active-sessions:columns.age'), render: (data, type) => type === 'sort' ? data.sort : data.display },
            { title: t('plugin.active-sessions:columns.last_access'), render: (data, type) => type === 'sort' ? data.sort : data.display },
            { title: t('plugin.active-sessions:columns.owner'), render: (data, type) => type === 'display' ? escapeHtml(ownerText(data)) : ownerText(data) },
            {
                title: t('plugin.active-sessions:columns.action'),
                orderable: false,
                render: (data, type) => {
                    if (type !== 'display') return '';
                    const label = escapeHtml(t('plugin.active-sessions:remove.button'));
                    return data.current
                        ? '<button class="remove-btn" disabled>' + label + '</button>'
                        : '<button class="remove-btn" data-session-id="' + escapeHtml(data.session_id) + '">' + label + '</button>';
                },
            },
        ],
        order: [[1, 'asc']],
        pageLength: 25,
        language: {
            search: t('plugin.active-sessions:table.search'),
            lengthMenu: t('plugin.active-sessions:table.length_menu'),
            info: t('plugin.active-sessions:table.info'),
            infoEmpty: t('plugin.active-sessions:table.info_empty'),
            infoFiltered: t('plugin.active-sessions:table.info_filtered'),
            emptyTable: t('plugin.active-sessions:table.empty'),
            zeroRecords: t('plugin.active-sessions:table.zero_records'),
        },
    });

    // Reload table data every 5 seconds without resetting pagination or sort
    setInterval(() => table.ajax.reload(null, false), 5000);

    /** @returns {string} The message to the users; empty for the default message in each user's language */
    const message = () => String($('#end-all-message').val() || '').trim();

    /**
     * @param {string} targetId
     */
    async function removeSession(targetId) {
        if (!await pteDialog.confirm(t('plugin.active-sessions:remove.confirm'), t('plugin.active-sessions:remove.title'), { okLabel: t('plugin.active-sessions:remove.button'), danger: true })) return;
        try {
            await sandbox.callPluginApi(
                '/api/plugins/active-sessions/remove',
                'POST',
                { target_session_id: targetId, message: message() }
            );
            table.ajax.reload(null, false);
        } catch (err) {
            await pteDialog.alert(err.message, t('plugin.active-sessions:error'));
        }
    }

    async function endAllSessions() {
        if (!await pteDialog.confirm(t('plugin.active-sessions:end_all.confirm'), t('plugin.active-sessions:end_all.title'), { okLabel: t('plugin.active-sessions:end_all.ok'), danger: true })) return;
        try {
            await sandbox.callPluginApi('/api/plugins/active-sessions/remove-all', 'POST', { message: message() });
            table.ajax.reload(null, false);
        } catch (err) {
            await pteDialog.alert(err.message, t('plugin.active-sessions:error'));
        }
    }

    $('#sessionsTable').on('click', 'button.remove-btn[data-session-id]', function () {
        removeSession(this.dataset.sessionId);
    });
    $('#end-all-btn').on('click', endAllSessions);
});
