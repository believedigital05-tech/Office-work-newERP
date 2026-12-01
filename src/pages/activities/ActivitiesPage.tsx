import { useEffect, useState, useCallback } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TablePagination from '@mui/material/TablePagination';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import CircularProgress from '@mui/material/CircularProgress';
import Typography from '@mui/material/Typography';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Grid from '@mui/material/Grid';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import Fab from '@mui/material/Fab';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardActions from '@mui/material/CardActions';
import Stack from '@mui/material/Stack';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import ViewListIcon from '@mui/icons-material/ViewList';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import ViewAgendaIcon from '@mui/icons-material/ViewAgenda';
import ScheduleIcon from '@mui/icons-material/Schedule';
import PersonIcon from '@mui/icons-material/Person';
import BusinessIcon from '@mui/icons-material/Business';
import MinimizeIcon from '@mui/icons-material/Minimize';
import VisibilityIcon from '@mui/icons-material/Visibility';
import CheckBoxIcon from '@mui/icons-material/CheckBox';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import { supabase } from '../../lib/supabase';
import type { Activity, Client, Employee, ActivityType } from '../../types';
import PageHeader from '../../components/common/PageHeader';
import StatusChip from '../../components/common/StatusChip';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { useAuth } from '../../contexts/AuthContext';
import { logAudit } from '../../lib/audit';
import { useMinimize } from '../../contexts/MinimizeContext';
import { format, isPast } from 'date-fns';

const ACTIVITY_DIALOG_WINDOW_ID = 'activity-form';
const STATUS_OPTS = ['all', 'not_started', 'in_progress', 'completed', 'on_hold', 'cancelled'];
const PRIORITY_OPTS = ['low', 'medium', 'high', 'urgent'];
type ViewMode = 'table' | 'list' | 'detailed';

export default function ActivitiesPage() {
  const { profile, user } = useAuth();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));

  const [activities, setActivities] = useState<Activity[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editActivity, setEditActivity] = useState<Activity | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{ open: boolean; activity: Activity | null }>({ open: false, activity: null });
  const [clients, setClients] = useState<Client[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [activityTypes, setActivityTypes] = useState<ActivityType[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>(() => (localStorage.getItem('activitiesViewMode') as ViewMode) || 'table');
  const [viewActivity, setViewActivity] = useState<Activity | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState<{ status: string; priority: string; assigned_employee_id: string }>({ status: '', priority: '', assigned_employee_id: '' });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState('');
  const [bulkNotice, setBulkNotice] = useState('');
  const { minimize, remove } = useMinimize();
  const [dialogMinimized, setDialogMinimized] = useState(false);
  const defaultForm = { title: '', activity_type_id: '', client_id: '', assigned_employee_id: '', priority: 'medium', status: 'not_started', start_date: '', due_date: '', completion_date: '', notes: '', reminder_date: '' };
  const [form, setForm] = useState(defaultForm);

  const canEdit = profile?.role === 'admin' || profile?.role === 'manager' || profile?.role === 'staff';

  useEffect(() => {
    localStorage.setItem('activitiesViewMode', viewMode);
  }, [viewMode]);

  useEffect(() => {
    if (!dialogOpen) {
      setDialogMinimized(false);
      remove(ACTIVITY_DIALOG_WINDOW_ID);
    }
  }, [dialogOpen, remove]);

  useEffect(() => () => remove(ACTIVITY_DIALOG_WINDOW_ID), [remove]);

  function handleDialogMinimize() {
    minimize({
      id: ACTIVITY_DIALOG_WINDOW_ID,
      title: editActivity ? 'Edit Activity' : 'Add Activity',
      onRestore: () => setDialogMinimized(false),
    });
    setDialogMinimized(true);
  }

  const loadActivities = useCallback(async () => {
    setLoading(true);
    let query = supabase.from('activities')
      .select('*, activity_type:activity_types(name), client:clients(client_name,client_id), assigned_employee:employees(full_name)', { count: 'exact' })
      .eq('is_deleted', false)
      .order('due_date', { ascending: true, nullsFirst: false })
      .range(page * rowsPerPage, (page + 1) * rowsPerPage - 1);
    if (statusFilter !== 'all') query = query.eq('status', statusFilter);
    if (search) query = query.or(`title.ilike.%${search}%,activity_id.ilike.%${search}%`);
    const { data, count } = await query;
    setActivities((data as Activity[]) ?? []);
    setTotal(count ?? 0);
    setLoading(false);
  }, [page, rowsPerPage, search, statusFilter]);

  useEffect(() => { loadActivities(); }, [loadActivities]);

  useEffect(() => {
    supabase.from('clients').select('id,client_name,client_id').eq('is_deleted', false).order('client_name').then(r => setClients((r.data ?? []) as Client[]));
    supabase.from('employees').select('*').eq('status', 'active').order('full_name').then(r => setEmployees(r.data ?? []));
    supabase.from('activity_types').select('*').eq('is_active', true).order('sort_order').then(r => setActivityTypes(r.data ?? []));
  }, []);

  function openEdit(activity: Activity | null) {
    setEditActivity(activity);
    if (activity) {
      setForm({ title: activity.title, activity_type_id: activity.activity_type_id ?? '', client_id: activity.client_id ?? '', assigned_employee_id: activity.assigned_employee_id ?? '', priority: activity.priority, status: activity.status, start_date: activity.start_date ?? '', due_date: activity.due_date ?? '', completion_date: activity.completion_date ?? '', notes: activity.notes ?? '', reminder_date: activity.reminder_date ? activity.reminder_date.split('T')[0] : '' });
    } else {
      setForm(defaultForm);
    }
    setError(''); setDialogOpen(true);
  }

  async function handleSave() {
    if (!form.title.trim()) { setError('Title is required.'); return; }
    setSaving(true); setError('');
    try {
      const payload = { ...form, activity_type_id: form.activity_type_id || null, client_id: form.client_id || null, assigned_employee_id: form.assigned_employee_id || null, start_date: form.start_date || null, due_date: form.due_date || null, completion_date: form.completion_date || null, reminder_date: form.reminder_date ? new Date(form.reminder_date).toISOString() : null };
      if (editActivity) {
        await supabase.from('activities').update({ ...payload, updated_by: user?.id, updated_at: new Date().toISOString() }).eq('id', editActivity.id);
        await logAudit({ action: 'UPDATE', module: 'activities', record_id: editActivity.id, record_display: form.title }, user?.id, profile?.full_name);
      } else {
        const actId = `AC${Date.now().toString().slice(-6)}`;
        const { data } = await supabase.from('activities').insert({ ...payload, activity_id: actId, created_by: user?.id, updated_by: user?.id }).select().single();
        await logAudit({ action: 'CREATE', module: 'activities', record_id: (data as Activity)?.id, record_display: form.title }, user?.id, profile?.full_name);
      }
      setDialogOpen(false); loadActivities();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function markComplete(activity: Activity) {
    await supabase.from('activities').update({ status: 'completed', completion_date: new Date().toISOString().split('T')[0], updated_by: user?.id }).eq('id', activity.id);
    await logAudit({ action: 'COMPLETE', module: 'activities', record_id: activity.id, record_display: activity.title }, user?.id, profile?.full_name);
    loadActivities();
  }

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selected.size === activities.length) setSelected(new Set());
    else setSelected(new Set(activities.map(a => a.id)));
  }

  async function handleBulkSave() {
    if (!bulkForm.status && !bulkForm.priority && !bulkForm.assigned_employee_id) { setBulkError('Choose at least one field to update.'); return; }
    setBulkBusy(true); setBulkError('');
    try {
      const patch: Record<string, unknown> = { updated_by: user?.id, updated_at: new Date().toISOString() };
      if (bulkForm.status) {
        patch.status = bulkForm.status;
        if (bulkForm.status === 'completed') patch.completion_date = new Date().toISOString().split('T')[0];
      }
      if (bulkForm.priority) patch.priority = bulkForm.priority;
      if (bulkForm.assigned_employee_id) patch.assigned_employee_id = bulkForm.assigned_employee_id;
      const ids = Array.from(selected);
      for (const id of ids) {
        await supabase.from('activities').update(patch).eq('id', id);
        const act = activities.find(a => a.id === id);
        await logAudit({ action: 'BULK_UPDATE', module: 'activities', record_id: id, record_display: act?.title ?? id }, user?.id, profile?.full_name);
      }
      setBulkNotice(`Updated ${ids.length} activit${ids.length > 1 ? 'ies' : 'y'}.`);
      setBulkOpen(false);
      setBulkForm({ status: '', priority: '', assigned_employee_id: '' });
      setSelected(new Set());
      loadActivities();
    } catch (err: unknown) {
      setBulkError(err instanceof Error ? err.message : 'Bulk update failed');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleDelete(reason?: string) {
    if (!deleteDialog.activity) return;
    await supabase.from('activities').update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: user?.id, delete_reason: reason }).eq('id', deleteDialog.activity.id);
    await logAudit({ action: 'DELETE', module: 'activities', record_id: deleteDialog.activity.id, record_display: deleteDialog.activity.title, notes: reason }, user?.id, profile?.full_name);
    setDeleteDialog({ open: false, activity: null }); loadActivities();
  }

  return (
    <Box sx={{ pb: { xs: 10, md: 0 } }}>
      <PageHeader
        title="Activity Register"
        subtitle={`${total} activities`}
        action={!isMobile && canEdit ? <Button startIcon={<AddIcon />} variant="contained" onClick={() => openEdit(null)}>Add Activity</Button> : undefined}
      />

      <Paper sx={{ mb: 2, p: 2 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
          <TextField placeholder="Search title, ID..." value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} size="small" fullWidth InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> }} />
          <TextField select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(0); }} size="small" label="Status" sx={{ minWidth: 130 }}>
            {STATUS_OPTS.map(s => <MenuItem key={s} value={s}>{s === 'all' ? 'All' : s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}</MenuItem>)}
          </TextField>
          {!isMobile && (
            <ToggleButtonGroup
              value={viewMode}
              exclusive
              onChange={(_, v: ViewMode | null) => v && setViewMode(v)}
              size="small"
              sx={{ flexShrink: 0 }}
            >
              <ToggleButton value="table" title="Table View"><ViewListIcon sx={{ fontSize: 18 }} /></ToggleButton>
              <ToggleButton value="list" title="List View"><ViewModuleIcon sx={{ fontSize: 18 }} /></ToggleButton>
              <ToggleButton value="detailed" title="Detailed View"><ViewAgendaIcon sx={{ fontSize: 18 }} /></ToggleButton>
            </ToggleButtonGroup>
          )}
        </Stack>
      </Paper>

      {bulkNotice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setBulkNotice('')}>{bulkNotice}</Alert>}

      {!isMobile && canEdit && activities.length > 0 && (
        <Paper sx={{ mb: 2, p: 1.5, px: 2 }}>
          <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
            <Checkbox
              indeterminate={selected.size > 0 && selected.size < activities.length}
              checked={activities.length > 0 && selected.size === activities.length}
              onChange={toggleSelectAll}
              size="small"
            />
            <Typography variant="body2">Select all on page</Typography>
            {selected.size > 0 && (
              <Button size="small" variant="contained" startIcon={<CheckBoxIcon />} onClick={() => { setBulkError(''); setBulkOpen(true); }}>
                Bulk Edit {selected.size}
              </Button>
            )}
          </Stack>
        </Paper>
      )}

      {isMobile ? (
        <Box>
          {loading ? <Box display="flex" justifyContent="center" py={4}><CircularProgress /></Box>
            : activities.length === 0 ? <Paper sx={{ p: 4, textAlign: 'center' }}><Typography color="text.secondary">No activities found</Typography></Paper>
            : activities.map(a => {
              const isOverdue = a.due_date && isPast(new Date(a.due_date)) && a.status !== 'completed' && a.status !== 'cancelled';
              return (
                <Card key={a.id} sx={{ mb: 1.5, borderLeft: isOverdue ? 3 : 0, borderLeftColor: 'error.main' }}>
                  <CardContent sx={{ pb: 1 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 0.5 }}>
                      <Typography variant="caption" color="primary.main" fontWeight={700}>{a.activity_id}</Typography>
                      <StatusChip status={a.priority} />
                    </Box>
                    <Typography variant="subtitle2" fontWeight={600}>{a.title}</Typography>
                    <Typography variant="caption" color="text.secondary" display="block">
                      {(a.client as { client_name: string } | undefined)?.client_name ?? 'No client'}
                    </Typography>
                    <Box sx={{ display: 'flex', gap: 1, mt: 0.5, flexWrap: 'wrap' }}>
                      <StatusChip status={a.status} />
                      {a.due_date && <Chip label={format(new Date(a.due_date), 'dd MMM')} size="small" color={isOverdue ? 'error' : 'default'} />}
                    </Box>
                  </CardContent>
                  {canEdit && (
                    <CardActions sx={{ pt: 0, px: 2, pb: 1 }}>
                      <IconButton size="small" onClick={() => setViewActivity(a)}><VisibilityIcon fontSize="small" /></IconButton>
                      {a.status !== 'completed' && a.status !== 'cancelled' && <IconButton size="small" color="success" onClick={() => markComplete(a)}><CheckCircleIcon fontSize="small" /></IconButton>}
                      <IconButton size="small" onClick={() => openEdit(a)}><EditIcon fontSize="small" /></IconButton>
                      {profile?.role === 'admin' && <IconButton size="small" color="error" onClick={() => setDeleteDialog({ open: true, activity: a })}><DeleteIcon fontSize="small" /></IconButton>}
                    </CardActions>
                  )}
                </Card>
              );
            })}
          {total > rowsPerPage && (
            <Box sx={{ display: 'flex', justifyContent: 'center', gap: 2, py: 2 }}>
              <Button disabled={page === 0} onClick={() => setPage(p => p - 1)} size="small">Prev</Button>
              <Typography variant="body2" sx={{ my: 'auto' }}>{page + 1} / {Math.ceil(total / rowsPerPage)}</Typography>
              <Button disabled={(page + 1) * rowsPerPage >= total} onClick={() => setPage(p => p + 1)} size="small">Next</Button>
            </Box>
          )}
        </Box>
      ) : viewMode === 'detailed' ? (
        <Box>
          {loading ? <Box display="flex" justifyContent="center" py={4}><CircularProgress /></Box>
            : activities.length === 0 ? <Paper sx={{ p: 4, textAlign: 'center' }}><Typography color="text.secondary">No activities found</Typography></Paper>
            : <Grid container spacing={2}>
                {activities.map(a => {
                  const isOverdue = a.due_date && isPast(new Date(a.due_date)) && a.status !== 'completed' && a.status !== 'cancelled';
                  return (
                    <Grid size={{ xs: 12, sm: 6, lg: 4 }} key={a.id}>
                      <Card sx={{
                        height: '100%', display: 'flex', flexDirection: 'column',
                        borderLeft: isOverdue ? 3 : 0, borderLeftColor: 'error.main',
                        transition: 'all 0.25s ease',
                        '&:hover': { boxShadow: 4, transform: 'translateY(-2px)' },
                        animation: 'fadeInUp 0.3s ease-out',
                      }}>
                        <CardContent sx={{ flex: 1, pb: 1 }}>
                          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                            <Typography variant="caption" color="primary.main" fontWeight={700}>{a.activity_id}</Typography>
                            <StatusChip status={a.priority} />
                          </Box>
                          <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 0.5 }}>{a.title}</Typography>
                          {a.notes && <Typography variant="body2" color="text.secondary" sx={{ mb: 1, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{a.notes}</Typography>}
                          <Stack spacing={0.5} sx={{ mt: 1 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                              <BusinessIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
                              <Typography variant="caption" color="text.secondary">{(a.client as { client_name: string } | undefined)?.client_name ?? 'No client'}</Typography>
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                              <PersonIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
                              <Typography variant="caption" color="text.secondary">{(a.assigned_employee as { full_name: string } | undefined)?.full_name ?? 'Unassigned'}</Typography>
                            </Box>
                            {a.due_date && (
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                <ScheduleIcon sx={{ fontSize: 14, color: isOverdue ? 'error.main' : 'text.secondary' }} />
                                <Typography variant="caption" color={isOverdue ? 'error.main' : 'text.secondary'} fontWeight={isOverdue ? 700 : 400}>
                                  Due {format(new Date(a.due_date), 'dd MMM yyyy')}
                                </Typography>
                              </Box>
                            )}
                          </Stack>
                          <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
                            <StatusChip status={a.status} />
                            {(a.activity_type as { name: string } | undefined)?.name && <Chip label={(a.activity_type as { name: string }).name} size="small" variant="outlined" />}
                          </Box>
                        </CardContent>
                        {canEdit && (
                          <CardActions sx={{ pt: 0, px: 2, pb: 1.5 }}>
                            <Button size="small" startIcon={<VisibilityIcon />} onClick={() => setViewActivity(a)}>View</Button>
                            {a.status !== 'completed' && a.status !== 'cancelled' && <Button size="small" color="success" startIcon={<CheckCircleIcon />} onClick={() => markComplete(a)}>Complete</Button>}
                            <Box sx={{ flex: 1 }} />
                            <IconButton size="small" onClick={() => openEdit(a)}><EditIcon fontSize="small" /></IconButton>
                            {profile?.role === 'admin' && <IconButton size="small" color="error" onClick={() => setDeleteDialog({ open: true, activity: a })}><DeleteIcon fontSize="small" /></IconButton>}
                          </CardActions>
                        )}
                      </Card>
                    </Grid>
                  );
                })}
              </Grid>}
          <TablePagination component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} onRowsPerPageChange={e => { setRowsPerPage(Number(e.target.value)); setPage(0); }} rowsPerPageOptions={[10, 25, 50, 100]} />
        </Box>
      ) : viewMode === 'list' ? (
        <Box>
          {loading ? <Box display="flex" justifyContent="center" py={4}><CircularProgress /></Box>
            : activities.length === 0 ? <Paper sx={{ p: 4, textAlign: 'center' }}><Typography color="text.secondary">No activities found</Typography></Paper>
            : activities.map(a => {
              const isOverdue = a.due_date && isPast(new Date(a.due_date)) && a.status !== 'completed' && a.status !== 'cancelled';
              return (
                <Card key={a.id} sx={{
                  mb: 1, cursor: 'pointer',
                  borderLeft: isOverdue ? 3 : 0, borderLeftColor: 'error.main',
                  transition: 'all 0.2s ease',
                  '&:hover': { boxShadow: 3, transform: 'translateX(2px)' },
                  animation: 'fadeInUp 0.2s ease-out',
                }} onClick={() => openEdit(a)}>
                  <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                      <Typography variant="caption" color="primary.main" fontWeight={700} sx={{ minWidth: 70 }}>{a.activity_id}</Typography>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" fontWeight={600} noWrap>{a.title}</Typography>
                        <Typography variant="caption" color="text.secondary" noWrap>
                          {(a.client as { client_name: string } | undefined)?.client_name ?? 'No client'}
                          {a.due_date && ` · Due ${format(new Date(a.due_date), 'dd MMM')}`}
                        </Typography>
                      </Box>
                      <StatusChip status={a.status} />
                      <StatusChip status={a.priority} />
                      {canEdit && (
                        <Box onClick={(e) => e.stopPropagation()} sx={{ display: 'flex', gap: 0.5 }}>
                          <IconButton size="small" onClick={() => setViewActivity(a)}><VisibilityIcon sx={{ fontSize: 16 }} /></IconButton>
                          {a.status !== 'completed' && a.status !== 'cancelled' && <IconButton size="small" color="success" onClick={() => markComplete(a)}><CheckCircleIcon sx={{ fontSize: 16 }} /></IconButton>}
                          <IconButton size="small" onClick={() => openEdit(a)}><EditIcon sx={{ fontSize: 16 }} /></IconButton>
                          {profile?.role === 'admin' && <IconButton size="small" color="error" onClick={() => setDeleteDialog({ open: true, activity: a })}><DeleteIcon sx={{ fontSize: 16 }} /></IconButton>}
                        </Box>
                      )}
                    </Box>
                  </CardContent>
                </Card>
              );
            })}
          <TablePagination component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} onRowsPerPageChange={e => { setRowsPerPage(Number(e.target.value)); setPage(0); }} rowsPerPageOptions={[10, 25, 50, 100]} />
        </Box>
      ) : (
        <Paper>
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small" sx={{ minWidth: 900 }}>
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox">
                    <Checkbox
                      indeterminate={selected.size > 0 && selected.size < activities.length}
                      checked={activities.length > 0 && selected.size === activities.length}
                      onChange={toggleSelectAll}
                    />
                  </TableCell>
                  <TableCell>ID</TableCell>
                  <TableCell>Title</TableCell>
                  <TableCell>Client</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>Assigned To</TableCell>
                  <TableCell>Due Date</TableCell>
                  <TableCell>Priority</TableCell>
                  <TableCell>Status</TableCell>
                  {canEdit && <TableCell align="right">Actions</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {loading ? <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4 }}><CircularProgress size={24} /></TableCell></TableRow>
                  : activities.length === 0 ? <TableRow><TableCell colSpan={9} align="center" sx={{ py: 4 }}><Typography color="text.secondary">No activities found</Typography></TableCell></TableRow>
                  : activities.map(a => {
                    const isOverdue = a.due_date && isPast(new Date(a.due_date)) && a.status !== 'completed' && a.status !== 'cancelled';
                    return (
                      <TableRow key={a.id} hover sx={{ bgcolor: isOverdue ? 'error.50' : undefined }}>
                        <TableCell padding="checkbox" onClick={(e) => { e.stopPropagation(); toggleSelect(a.id); }}>
                          <Checkbox checked={selected.has(a.id)} />
                        </TableCell>
                        <TableCell><Typography variant="body2" fontWeight={600} color="primary.main">{a.activity_id}</Typography></TableCell>
                        <TableCell><Typography variant="body2" fontWeight={500}>{a.title}</Typography>{a.notes && <Typography variant="caption" color="text.secondary" noWrap>{a.notes.substring(0, 40)}</Typography>}</TableCell>
                        <TableCell><Typography variant="body2">{(a.client as { client_name: string } | undefined)?.client_name ?? '-'}</Typography></TableCell>
                        <TableCell>{(a.activity_type as { name: string } | undefined)?.name ?? '-'}</TableCell>
                        <TableCell>{(a.assigned_employee as { full_name: string } | undefined)?.full_name ?? '-'}</TableCell>
                        <TableCell>{a.due_date ? <Chip label={format(new Date(a.due_date), 'dd MMM yy')} size="small" color={isOverdue ? 'error' : 'default'} /> : '-'}</TableCell>
                        <TableCell><StatusChip status={a.priority} /></TableCell>
                        <TableCell><StatusChip status={a.status} /></TableCell>
                        {canEdit && (
                          <TableCell align="right">
                            <Tooltip title="View Details"><IconButton size="small" onClick={() => setViewActivity(a)}><VisibilityIcon fontSize="small" /></IconButton></Tooltip>
                            {a.status !== 'completed' && a.status !== 'cancelled' && <Tooltip title="Mark Complete"><IconButton size="small" color="success" onClick={() => markComplete(a)}><CheckCircleIcon fontSize="small" /></IconButton></Tooltip>}
                            <Tooltip title="Edit"><IconButton size="small" onClick={() => openEdit(a)}><EditIcon fontSize="small" /></IconButton></Tooltip>
                            {profile?.role === 'admin' && <Tooltip title="Delete"><IconButton size="small" color="error" onClick={() => setDeleteDialog({ open: true, activity: a })}><DeleteIcon fontSize="small" /></IconButton></Tooltip>}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          </Box>
          <TablePagination component="div" count={total} page={page} onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} onRowsPerPageChange={e => { setRowsPerPage(Number(e.target.value)); setPage(0); }} rowsPerPageOptions={[10, 25, 50, 100]} />
        </Paper>
      )}

      {isMobile && canEdit && <Fab color="primary" onClick={() => openEdit(null)} sx={{ position: 'fixed', bottom: 24, right: 24, zIndex: 1200 }}><AddIcon /></Fab>}

      <Dialog open={dialogOpen && !dialogMinimized} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth fullScreen={isMobile}>
        <DialogTitle sx={{ pr: 6 }}>
          {editActivity ? 'Edit Activity' : 'Add Activity'}
          <IconButton onClick={handleDialogMinimize} aria-label="Minimize" sx={{ position: 'absolute', right: 8, top: 8 }}><MinimizeIcon /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Grid container spacing={2}>
            <Grid size={12}><TextField label="Title *" value={form.title} onChange={e => setForm(p => ({ ...p, title: e.target.value }))} fullWidth size="small" /></Grid>
            <Grid size={{ xs: 12, sm: 6 }}><TextField select label="Activity Type" value={form.activity_type_id} onChange={e => setForm(p => ({ ...p, activity_type_id: e.target.value }))} fullWidth size="small"><MenuItem value="">-- None --</MenuItem>{activityTypes.map(t => <MenuItem key={t.id} value={t.id}>{t.name}</MenuItem>)}</TextField></Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <Autocomplete options={clients} getOptionLabel={c => `${c.client_id} - ${c.client_name}`} value={clients.find(c => c.id === form.client_id) ?? null} onChange={(_, v) => setForm(p => ({ ...p, client_id: v?.id ?? '' }))} renderInput={params => <TextField {...params} label="Client" size="small" />} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}><TextField select label="Assigned To" value={form.assigned_employee_id} onChange={e => setForm(p => ({ ...p, assigned_employee_id: e.target.value }))} fullWidth size="small"><MenuItem value="">-- None --</MenuItem>{employees.map(e => <MenuItem key={e.id} value={e.id}>{e.full_name}</MenuItem>)}</TextField></Grid>
            <Grid size={{ xs: 12, sm: 3 }}><TextField select label="Priority" value={form.priority} onChange={e => setForm(p => ({ ...p, priority: e.target.value }))} fullWidth size="small">{PRIORITY_OPTS.map(p => <MenuItem key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</MenuItem>)}</TextField></Grid>
            <Grid size={{ xs: 12, sm: 3 }}><TextField select label="Status" value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value }))} fullWidth size="small">{STATUS_OPTS.filter(s => s !== 'all').map(s => <MenuItem key={s} value={s}>{s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}</MenuItem>)}</TextField></Grid>
            <Grid size={{ xs: 12, sm: 4 }}><TextField label="Start Date" type="date" value={form.start_date} onChange={e => setForm(p => ({ ...p, start_date: e.target.value }))} fullWidth size="small" InputLabelProps={{ shrink: true }} /></Grid>
            <Grid size={{ xs: 12, sm: 4 }}><TextField label="Due Date" type="date" value={form.due_date} onChange={e => setForm(p => ({ ...p, due_date: e.target.value }))} fullWidth size="small" InputLabelProps={{ shrink: true }} /></Grid>
            <Grid size={{ xs: 12, sm: 4 }}><TextField label="Reminder Date" type="date" value={form.reminder_date} onChange={e => setForm(p => ({ ...p, reminder_date: e.target.value }))} fullWidth size="small" InputLabelProps={{ shrink: true }} /></Grid>
            <Grid size={12}><TextField label="Notes" value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} fullWidth size="small" multiline rows={3} /></Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
          <Button onClick={handleSave} variant="contained" disabled={saving} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}>{editActivity ? 'Save' : 'Add'}</Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog open={deleteDialog.open} title="Delete Activity" message={`Delete activity "${deleteDialog.activity?.title}"?`} requireReason onConfirm={handleDelete} onCancel={() => setDeleteDialog({ open: false, activity: null })} />

      <Dialog open={viewActivity !== null} onClose={() => setViewActivity(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Activity Details</DialogTitle>
        <DialogContent dividers>
          {viewActivity && (
            <>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                <Typography variant="h6" fontWeight={600}>{viewActivity.title}</Typography>
                <StatusChip status={viewActivity.status} />
              </Box>
              <Divider sx={{ mb: 2 }} />
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}><Typography variant="caption" color="text.secondary">Activity ID</Typography><Typography variant="body2" fontWeight={500}>{viewActivity.activity_id}</Typography></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><Typography variant="caption" color="text.secondary">Activity Type</Typography><Typography variant="body2" fontWeight={500}>{(viewActivity.activity_type as { name: string } | undefined)?.name ?? '-'}</Typography></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><Typography variant="caption" color="text.secondary">Client</Typography><Typography variant="body2" fontWeight={500}>{(viewActivity.client as { client_name: string } | undefined)?.client_name ?? '-'}</Typography></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><Typography variant="caption" color="text.secondary">Assigned To</Typography><Typography variant="body2" fontWeight={500}>{(viewActivity.assigned_employee as { full_name: string } | undefined)?.full_name ?? 'Unassigned'}</Typography></Grid>
                <Grid size={{ xs: 12, sm: 4 }}><Typography variant="caption" color="text.secondary">Priority</Typography><Box><StatusChip status={viewActivity.priority} /></Box></Grid>
                <Grid size={{ xs: 12, sm: 4 }}><Typography variant="caption" color="text.secondary">Start Date</Typography><Typography variant="body2" fontWeight={500}>{viewActivity.start_date ? format(new Date(viewActivity.start_date), 'dd MMM yyyy') : '-'}</Typography></Grid>
                <Grid size={{ xs: 12, sm: 4 }}><Typography variant="caption" color="text.secondary">Due Date</Typography><Typography variant="body2" fontWeight={500}>{viewActivity.due_date ? format(new Date(viewActivity.due_date), 'dd MMM yyyy') : '-'}</Typography></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><Typography variant="caption" color="text.secondary">Reminder Date</Typography><Typography variant="body2" fontWeight={500}>{viewActivity.reminder_date ? format(new Date(viewActivity.reminder_date), 'dd MMM yyyy') : '-'}</Typography></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><Typography variant="caption" color="text.secondary">Completion Date</Typography><Typography variant="body2" fontWeight={500}>{viewActivity.completion_date ? format(new Date(viewActivity.completion_date), 'dd MMM yyyy') : '-'}</Typography></Grid>
                <Grid size={12}><Typography variant="caption" color="text.secondary">Notes</Typography><Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{viewActivity.notes || '-'}</Typography></Grid>
              </Grid>
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setViewActivity(null)}>Close</Button>
          <Button onClick={() => { const a = viewActivity; setViewActivity(null); openEdit(a); }} variant="contained" startIcon={<EditIcon />}>Edit</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={bulkOpen} onClose={() => setBulkOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Bulk Edit {selected.size} Activit{selected.size > 1 ? 'ies' : 'y'}</DialogTitle>
        <DialogContent dividers>
          {bulkError && <Alert severity="error" sx={{ mb: 2 }}>{bulkError}</Alert>}
          <Alert severity="info" sx={{ mb: 2 }}>
            Only the fields you set below will be changed. Leave a field as "No change" to keep each activity's existing value.
          </Alert>
          <Grid container spacing={2}>
            <Grid size={12}>
              <TextField select label="Status" value={bulkForm.status} onChange={e => setBulkForm(p => ({ ...p, status: e.target.value }))} fullWidth size="small">
                <MenuItem value="">-- No change --</MenuItem>
                {STATUS_OPTS.filter(s => s !== 'all').map(s => <MenuItem key={s} value={s}>{s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid size={12}>
              <TextField select label="Priority" value={bulkForm.priority} onChange={e => setBulkForm(p => ({ ...p, priority: e.target.value }))} fullWidth size="small">
                <MenuItem value="">-- No change --</MenuItem>
                {PRIORITY_OPTS.map(p => <MenuItem key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid size={12}>
              <TextField select label="Assigned To" value={bulkForm.assigned_employee_id} onChange={e => setBulkForm(p => ({ ...p, assigned_employee_id: e.target.value }))} fullWidth size="small">
                <MenuItem value="">-- No change --</MenuItem>
                {employees.map(e => <MenuItem key={e.id} value={e.id}>{e.full_name}</MenuItem>)}
              </TextField>
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBulkOpen(false)}>Cancel</Button>
          <Button onClick={handleBulkSave} variant="contained" disabled={bulkBusy} startIcon={bulkBusy ? <CircularProgress size={16} color="inherit" /> : undefined}>Apply to {selected.size}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
