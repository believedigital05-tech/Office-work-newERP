import { useEffect, useState, useCallback, useMemo } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';

import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import CircularProgress from '@mui/material/CircularProgress';
import RestoreIcon from '@mui/icons-material/Restore';
import ArchiveIcon from '@mui/icons-material/Archive';
import { supabase } from '../../lib/supabase';
import PageHeader from '../../components/common/PageHeader';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { useAuth } from '../../contexts/AuthContext';
import { logAudit } from '../../lib/audit';
import { format } from 'date-fns';

const MODULES = ['all', 'clients', 'physical_files', 'file_movements', 'couriers', 'activities'];
const RELOAD_INTERVAL_MS = 20000;

export default function RecycleBinPage() {
  const { profile, user } = useAuth();
  const [module, setModule] = useState('all');
  const [items, setItems] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [restoreDialog, setRestoreDialog] = useState<{ open: boolean; item: Record<string, unknown> | null; mod: string }>({ open: false, item: null, mod: '' });
  const [bulkDialog, setBulkDialog] = useState<null | 'restore' | 'dispose'>(null);
  const [disposeReason, setDisposeReason] = useState('');
  const [bulkError, setBulkError] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const isAdmin = profile?.role === 'admin';

  const loadDeleted = useCallback(async () => {
    const fetchModule = async (mod: string, table: string) => {
      const { data } = await supabase.from(table).select('*').eq('is_deleted', true).order('deleted_at', { ascending: false }).limit(50);
      return (data ?? []).map(r => ({ ...r, _module: mod, _table: table }));
    };
    const mods: [string, string][] = [
      ['clients', 'clients'], ['files', 'physical_files'],
      ['movements', 'file_movements'], ['couriers', 'couriers'], ['activities', 'activities'],
    ];
    let results: Array<Record<string, unknown>> = [];
    if (module === 'all') {
      const all = await Promise.all(mods.map(([m, t]) => fetchModule(m, t)));
      results = all.flat();
    } else {
      const found = mods.find(([m, t]) => m === module || t === module);
      if (found) results = await fetchModule(found[0], found[1]);
    }
    results.sort((a, b) => new Date((b.deleted_at as string) ?? 0).getTime() - new Date((a.deleted_at as string) ?? 0).getTime());
    setItems(results);
    setLoading(false);
  }, [module]);

  useEffect(() => { setSelected(new Set()); setLoading(true); loadDeleted(); }, [loadDeleted]);

  // Automatically pick up new deletions without a manual refresh.
  useEffect(() => {
    if (!isAdmin) return;
    const timer = setInterval(() => { loadDeleted(); }, RELOAD_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isAdmin, loadDeleted]);

  const selectedItems = useMemo(() => items.filter(i => selected.has(`${i._table}-${i.id}`)), [items, selected]);
  const selectedFiles = useMemo(() => selectedItems.filter(i => i._table === 'physical_files'), [selectedItems]);

  function toggleSelect(key: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selected.size === items.length) setSelected(new Set());
    else setSelected(new Set(items.map(i => `${i._table}-${i.id}`)));
  }

  async function restoreOne(item: Record<string, unknown>) {
    await supabase.from(item._table as string).update({ is_deleted: false, deleted_at: null, deleted_by: null, delete_reason: null }).eq('id', item.id);
    await logAudit({ action: 'RESTORE', module: item._module as string, record_id: item.id as string, record_display: getDisplayName(item) }, user?.id, profile?.full_name);
  }

  async function disposeFile(item: Record<string, unknown>, reason: string) {
    await supabase.from('physical_files').update({
      is_deleted: false,
      deleted_at: null,
      deleted_by: null,
      delete_reason: null,
      status: 'archived',
      archived_at: new Date().toISOString(),
      archived_by: user?.id,
      archive_reason: reason,
      updated_by: user?.id,
      updated_at: new Date().toISOString(),
    }).eq('id', item.id);
    await logAudit({ action: 'DISPOSE', module: 'shredder', record_id: item.id as string, record_display: getDisplayName(item), notes: reason }, user?.id, profile?.full_name);
  }

  async function handleRestore() {
    const { item } = restoreDialog;
    if (!item) return;
    await restoreOne(item);
    setRestoreDialog({ open: false, item: null, mod: '' });
    loadDeleted();
  }

  async function handleBulk() {
    if (!bulkDialog) return;
    setBulkBusy(true);
    setBulkError('');
    try {
      if (bulkDialog === 'restore') {
        for (const item of selectedItems) await restoreOne(item);
        setNotice(`Restored ${selectedItems.length} record${selectedItems.length > 1 ? 's' : ''}.`);
      } else {
        if (!disposeReason.trim()) { setBulkError('Reason/Remarks is mandatory for disposal.'); return; }
        for (const item of selectedFiles) await disposeFile(item, disposeReason.trim());
        setNotice(`Moved ${selectedFiles.length} deleted file${selectedFiles.length > 1 ? 's' : ''} to the Shredder Archive History. They remain viewable and restorable there.`);
      }
      setBulkDialog(null);
      setDisposeReason('');
      setSelected(new Set());
      loadDeleted();
    } catch (err: unknown) {
      setBulkError(err instanceof Error ? err.message : 'Bulk action failed');
    } finally {
      setBulkBusy(false);
    }
  }

  function getDisplayName(item: Record<string, unknown>) {
    return (item.client_name ?? item.file_name ?? item.movement_id ?? item.courier_id ?? item.title ?? item.id) as string;
  }

  const disposeBlockedCount = selectedItems.length - selectedFiles.length;

  return (
    <Box>
      <PageHeader title="Recycle Bin" subtitle="Restore accidentally deleted records, or move deleted files to the Shredder Archive History" />

      {!isAdmin && (
        <Paper sx={{ p: 3, textAlign: 'center' }}>
          <Typography color="text.secondary">Only administrators can access the Recycle Bin.</Typography>
        </Paper>
      )}

      {isAdmin && (
        <>
          <Paper sx={{ mb: 2, p: 2 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} flexWrap="wrap" useFlexGap>
              <TextField select value={module} onChange={e => setModule(e.target.value)} size="small" label="Module" sx={{ width: 200 }}>
                {MODULES.map(m => <MenuItem key={m} value={m}>{m === 'all' ? 'All Modules' : m.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}</MenuItem>)}
              </TextField>
              {selected.size > 0 && (
                <>
                  <Button variant="outlined" color="primary" startIcon={<RestoreIcon />} onClick={() => { setBulkError(''); setBulkDialog('restore'); }}>
                    Restore {selected.size} selected
                  </Button>
                  <Button variant="contained" color="error" startIcon={<ArchiveIcon />} onClick={() => { setBulkError(''); setBulkDialog('dispose'); }}>
                    Move {selectedFiles.length} file{selectedFiles.length !== 1 ? 's' : ''} to Shredder
                  </Button>
                </>
              )}
            </Stack>
            {selected.size > 0 && selectedFiles.length === 0 && bulkDialog === null && (
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                Only deleted file records can be moved to the Shredder; other records can be bulk restored.
              </Typography>
            )}
          </Paper>

          {notice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert>}

          <Paper>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox">
                    <Checkbox
                      indeterminate={selected.size > 0 && selected.size < items.length}
                      checked={items.length > 0 && selected.size === items.length}
                      onChange={toggleSelectAll}
                    />
                  </TableCell>
                  <TableCell>Module</TableCell>
                  <TableCell>Record</TableCell>
                  <TableCell>Delete Reason</TableCell>
                  <TableCell>Deleted At</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {loading ? <TableRow><TableCell colSpan={6} align="center" sx={{ py: 4 }}><CircularProgress size={24} /></TableCell></TableRow>
                  : items.length === 0 ? <TableRow><TableCell colSpan={6} align="center" sx={{ py: 4 }}><Typography color="text.secondary">Recycle bin is empty</Typography></TableCell></TableRow>
                  : items.map(item => {
                    const key = `${item._table}-${item.id}`;
                    return (
                      <TableRow key={key} hover>
                        <TableCell padding="checkbox" onClick={(e) => { e.stopPropagation(); toggleSelect(key); }}>
                          <Checkbox checked={selected.has(key)} />
                        </TableCell>
                        <TableCell>
                          <Typography variant="caption" sx={{ textTransform: 'capitalize', bgcolor: 'primary.50', px: 1, py: 0.25, borderRadius: 1 }}>
                            {(item._module as string).replace(/_/g, ' ')}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" fontWeight={500}>{getDisplayName(item)}</Typography>
                        </TableCell>
                        <TableCell>{(item.delete_reason as string) ?? '-'}</TableCell>
                        <TableCell>{item.deleted_at ? format(new Date(item.deleted_at as string), 'dd MMM yyyy HH:mm') : '-'}</TableCell>
                        <TableCell align="right">
                          <Tooltip title="Restore">
                            <IconButton size="small" color="primary" onClick={() => setRestoreDialog({ open: true, item, mod: item._module as string })}>
                              <RestoreIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          {item._table === 'physical_files' && (
                            <Tooltip title="Move to Shredder Archive History">
                              <IconButton size="small" color="error" onClick={() => { setSelected(new Set([key])); setDisposeReason((item.delete_reason as string) ?? ''); setBulkError(''); setBulkDialog('dispose'); }}>
                                <ArchiveIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          </Paper>

          <ConfirmDialog
            open={restoreDialog.open}
            title="Restore Record"
            message={`Restore "${restoreDialog.item ? getDisplayName(restoreDialog.item) : ''}" from the recycle bin?`}
            confirmLabel="Restore"
            confirmColor="primary"
            onConfirm={handleRestore}
            onCancel={() => setRestoreDialog({ open: false, item: null, mod: '' })}
          />

          <Dialog open={bulkDialog === 'restore'} onClose={() => setBulkDialog(null)} maxWidth="xs" fullWidth>
            <DialogTitle>Bulk Restore</DialogTitle>
            <DialogContent dividers>
              <Alert severity="info">
                Restore {selectedItems.length} selected record{selectedItems.length > 1 ? 's' : ''} from the recycle bin? They will reappear in their original modules with all data intact.
              </Alert>
              {bulkError && <Alert severity="error" sx={{ mt: 2 }}>{bulkError}</Alert>}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setBulkDialog(null)}>Cancel</Button>
              <Button onClick={handleBulk} variant="contained" color="primary" disabled={bulkBusy} startIcon={bulkBusy ? <CircularProgress size={16} color="inherit" /> : <RestoreIcon />}>Restore All</Button>
            </DialogActions>
          </Dialog>

          <Dialog open={bulkDialog === 'dispose'} onClose={() => setBulkDialog(null)} maxWidth="xs" fullWidth>
            <DialogTitle>Move Deleted Files to Shredder</DialogTitle>
            <DialogContent dividers>
              {bulkError && <Alert severity="error" sx={{ mb: 2 }}>{bulkError}</Alert>}
              <Alert severity="warning" sx={{ mb: 2 }}>
                {selectedFiles.length} deleted file{selectedFiles.length !== 1 ? 's' : ''} will be moved out of the Recycle Bin into the Shredder Archive History with archived status.
                {disposeBlockedCount > 0 && ` ${disposeBlockedCount} non-file record${disposeBlockedCount > 1 ? 's' : ''} in your selection will be skipped.`} They remain fully viewable and restorable there.
              </Alert>
              <TextField
                label="Reason / Remarks *"
                value={disposeReason}
                onChange={e => setDisposeReason(e.target.value)}
                fullWidth size="small" multiline rows={3}
              />
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setBulkDialog(null)}>Cancel</Button>
              <Button onClick={handleBulk} variant="contained" color="error" disabled={bulkBusy || selectedFiles.length === 0} startIcon={bulkBusy ? <CircularProgress size={16} color="inherit" /> : <ArchiveIcon />}>Move to Shredder</Button>
            </DialogActions>
          </Dialog>
        </>
      )}
    </Box>
  );
}
