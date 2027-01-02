import { useState, useEffect, useMemo } from 'react';
import { useOutletContext, Navigate } from 'react-router-dom';
import { collection, doc, setDoc, onSnapshot } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { useToast } from '../../../context/ToastContext';
import { usePlatformLanguages } from '../../../hooks/usePlatformLanguages';
import CalendarBookingDetailsModal from '../../../components/admin/CalendarBookingDetailsModal';
import ResetBookingsDateRangeModal from '../../../components/admin/ResetBookingsDateRangeModal';
import {
  formatBookingDateRange,
  getBookingInvitationStatus,
  guestDetailsPatch,
  patchSyncedBookingList,
  type SyncedBooking,
} from '../../../lib/syncedBooking';
import { resetPropertyBookingsInDateRange } from '../../../lib/resetPropertyBookings';
import { extractBookingProvider } from '../../../lib/bookingProvider';
import { formatICalSyncError, formatICalSyncSuccessMessage, isCalendarSyncEnabled, syncPropertyTypeICalCallable } from '../../../lib/icalSync';
import { maybeTriggerAutoGuestInvite } from '../../../lib/autoGuestInvite';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Building, RefreshCw, Eraser } from 'lucide-react';
import { usePropertyListingQuery } from '../../../hooks/usePropertyListingQuery';

function bookingStatusLabel(status: ReturnType<typeof getBookingInvitationStatus>): string {
  switch (status) {
    case 'invited':
      return 'Invited';
    case 'ready_for_reservations':
      return 'Visit the reservations page for invitation settings';
    default:
      return 'Enter details to enable invitation';
  }
}

function bookingBorderClass(status: ReturnType<typeof getBookingInvitationStatus>): string {
  switch (status) {
    case 'invited':
      return 'border-l-red-500';
    case 'ready_for_reservations':
      return 'border-l-emerald-500';
    default:
      return 'border-l-blue-500';
  }
}

export default function Calendar() {
  const { propertyId, property } = useOutletContext<{
    propertyId: string;
    property: { autoSendGuestInviteWhenReady?: boolean; calendarSyncEnabled?: boolean };
  }>();
  const toast = useToast();
  const { languages } = usePlatformLanguages();
  const calendarSyncEnabled = isCalendarSyncEnabled(property);

  const [propertyTypes, setPropertyTypes] = useState<Array<{
    id: string;
    propertyTypeName?: string;
    iCalUrl?: string;
    syncedBookings?: SyncedBooking[];
  } & Record<string, unknown>>>([]);
  const propertyTypeIds = useMemo(() => propertyTypes.map((type) => type.id as string), [propertyTypes]);
  const { listingId: selectedTypeId, setListingId: setSelectedTypeId } = usePropertyListingQuery({
    validTypeIds: propertyTypeIds,
  });
  const [currentDate, setCurrentDate] = useState(new Date());
  const [isSyncing, setIsSyncing] = useState(false);
  const [detailsBooking, setDetailsBooking] = useState<SyncedBooking | null>(null);
  const [savingDetails, setSavingDetails] = useState(false);
  const [resetRangeOpen, setResetRangeOpen] = useState(false);

  useEffect(() => {
    if (!propertyId) return;
    const unsubscribe = onSnapshot(collection(db, 'properties', propertyId, 'propertyTypes'), (snapshot) => {
      const typesData = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      setPropertyTypes(typesData);
    });
    return () => unsubscribe();
  }, [propertyId]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = new Date(year, month, 1).getDay();
  const startDay = firstDayOfMonth === 0 ? 6 : firstDayOfMonth - 1;

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));
  const today = new Date();

  const selectedType = propertyTypes.find((t) => t.id === selectedTypeId);
  const resetScopeBookings: SyncedBooking[] = selectedType?.syncedBookings || [];

  const handleResetDateRange = async (rangeStart: string, rangeEnd: string) => {
    if (!selectedTypeId) return;
    try {
      const removed = await resetPropertyBookingsInDateRange(
        propertyId,
        propertyTypes,
        [selectedTypeId],
        rangeStart,
        rangeEnd
      );
      toast.success(
        removed === 1
          ? 'Removed 1 reservation from this unit.'
          : `Removed ${removed} reservations from this unit.`
      );
    } catch (error) {
      console.error('Reset bookings error:', error);
      toast.error('Failed to clear reservations for that date range.');
      throw error;
    }
  };

  const handleSync = async () => {
    if (!calendarSyncEnabled) {
      toast.warning('Calendar sync is disabled for this property.');
      return;
    }
    if (!selectedType?.iCalUrl || !selectedTypeId) return;
    setIsSyncing(true);

    try {
      const result = await syncPropertyTypeICalCallable(
        propertyId,
        selectedTypeId,
        selectedType.iCalUrl
      );
      toast.success(formatICalSyncSuccessMessage(result));
    } catch (error: unknown) {
      console.error('Sync error:', error);
      toast.error(formatICalSyncError(error));
    } finally {
      setIsSyncing(false);
    }
  };

  const saveBookingDetails = async (
    target: SyncedBooking,
    payload: {
      guestName: string;
      guestEmail: string;
      guestWhatsapp: string;
      guestLocale: string;
    }
  ) => {
    if (!payload.guestName || !payload.guestLocale) {
      toast.warning('Name and language are required.');
      return;
    }

    if (!selectedType?.syncedBookings) return;
    setSavingDetails(true);

    const updatedBookings = patchSyncedBookingList(
      selectedType.syncedBookings,
      target,
      guestDetailsPatch(payload)
    );

    try {
      const typeRef = doc(db, 'properties', propertyId, 'propertyTypes', selectedTypeId);
      await setDoc(typeRef, { syncedBookings: updatedBookings }, { merge: true });
      const autoInvite = await maybeTriggerAutoGuestInvite({
        property,
        propertyId,
        typeId: selectedTypeId,
        bookingId: target.id,
      });
      toast.success(
        autoInvite.sent
          ? 'Guest details saved and invitation email sent automatically.'
          : 'Guest details saved. View them under House Guests.'
      );
      setDetailsBooking(null);
    } catch (error) {
      console.error('Error saving guest details', error);
      toast.error('Failed to save guest details.');
    } finally {
      setSavingDetails(false);
    }
  };

  const getBookingsForDate = (day: number) => {
    if (!selectedType?.syncedBookings) return [];

    const cellDate = new Date(year, month, day);
    cellDate.setHours(0, 0, 0, 0);

    return selectedType.syncedBookings.filter((booking: SyncedBooking) => {
      if (!booking.start || !booking.end) return false;
      const startDate = new Date(booking.start);
      startDate.setHours(0, 0, 0, 0);
      const endDate = new Date(booking.end);
      endDate.setHours(0, 0, 0, 0);

      return cellDate >= startDate && cellDate < endDate;
    });
  };

  if (!calendarSyncEnabled) {
    return <Navigate to=".." replace />;
  }

  if (propertyTypes.length === 0) {
    return (
      <div className="text-center py-16 bg-gray-50 rounded-xl border border-dashed border-gray-200">
        <Building size={32} className="mx-auto text-gray-400 mb-3" />
        <h3 className="text-xl font-bold text-gray-900 mb-2">No Property Listings Configured</h3>
        <p className="text-gray-500 max-w-sm mx-auto mb-6">
          Availability calendars are managed per specific unit. Please create a unit first.
        </p>
      </div>
    );
  }

  const detailsProvider =
    detailsBooking &&
    (detailsBooking.provider ||
      extractBookingProvider(detailsBooking.summary || '', selectedType?.iCalUrl || ''));

  return (
    <div className="admin-page">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-4">
          <div className="h-10 w-10 bg-vailo-teal/5 text-vailo-teal rounded-xl flex items-center justify-center">
            <CalendarIcon size={20} />
          </div>
          <select
            value={selectedTypeId}
            onChange={(e) => setSelectedTypeId(e.target.value)}
            className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm font-bold text-gray-900 outline-none focus:ring-2 focus:ring-vailo-teal/20 focus:border-vailo-teal shadow-sm min-w-[200px]"
          >
            {propertyTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.propertyTypeName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3">
          {selectedType?.iCalUrl ? (
            <span className="text-xs font-medium text-green-700 bg-green-50 px-3 py-1.5 rounded-full border border-green-200 flex items-center">
              <span className="h-2 w-2 bg-green-500 rounded-full mr-2"></span> iCal Active
            </span>
          ) : (
            <span className="text-xs font-medium text-orange-700 bg-orange-50 px-3 py-1.5 rounded-full border border-orange-200">
              No iCal configured
            </span>
          )}

          <button
            type="button"
            onClick={() => setResetRangeOpen(true)}
            className="flex items-center px-4 py-2 bg-white border border-red-200 text-red-700 rounded-xl text-sm font-medium hover:bg-red-50 transition-colors shadow-sm"
          >
            <Eraser size={14} className="mr-2" />
            Clear date range
          </button>

          <button
            onClick={handleSync}
            disabled={!calendarSyncEnabled || !selectedType?.iCalUrl || isSyncing}
            className="flex items-center px-4 py-2 bg-vailo-teal text-white rounded-xl text-sm font-medium hover:bg-vailo-teal-hover disabled:opacity-50 disabled:bg-gray-400 transition-colors shadow-sm"
          >
            <RefreshCw size={14} className={`mr-2 ${isSyncing ? 'animate-spin text-white' : 'text-white'}`} />
            {isSyncing ? 'Syncing Bookings...' : 'Sync Now'}
          </button>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100 bg-gray-50/50">
          <h2 className="text-lg font-bold text-gray-900">
            {monthNames[month]} {year}
          </h2>
          <div className="flex gap-2">
            <button
              onClick={prevMonth}
              className="p-2 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-600 transition-colors"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              onClick={() => setCurrentDate(new Date())}
              className="px-4 py-2 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 text-sm font-medium text-gray-700 transition-colors"
            >
              Today
            </button>
            <button
              onClick={nextMonth}
              className="p-2 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-600 transition-colors"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-gray-100">
          {dayNames.map((day) => (
            <div
              key={day}
              className="py-3 text-center text-xs font-bold text-gray-500 uppercase tracking-wider"
            >
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 auto-rows-fr bg-gray-200 gap-px border-b border-gray-200">
          {Array.from({ length: startDay }).map((_, i) => (
            <div key={`empty-${i}`} className="bg-gray-50 min-h-[140px] p-2"></div>
          ))}

          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const isToday =
              day === today.getDate() && month === today.getMonth() && year === today.getFullYear();
            const todayStart = new Date();
            todayStart.setHours(0, 0, 0, 0);
            const isPast = new Date(year, month, day) < todayStart;

            const dayBookings = getBookingsForDate(day);

            return (
              <div
                key={day}
                className={`bg-white min-h-[140px] p-2 relative group transition-colors flex flex-col ${
                  isPast ? 'opacity-60 bg-gray-50/50' : 'hover:bg-gray-50'
                } ${dayBookings.length > 0 ? 'bg-vailo-teal/5/10' : ''}`}
              >
                <span
                  className={`inline-flex items-center justify-center w-7 h-7 text-sm font-semibold rounded-full mb-1 ${
                    isToday ? 'bg-vailo-teal text-white shadow-sm' : 'text-gray-700'
                  }`}
                >
                  {day}
                </span>

                <div className="flex-1 space-y-1.5 overflow-y-auto max-h-[90px] no-scrollbar">
                  {dayBookings.length > 0 ? (
                    dayBookings.map((booking: SyncedBooking) => {
                      const fallbackId = booking.id || `${booking.start}-${booking.end}`;
                      const providerName =
                        booking.provider ||
                        extractBookingProvider(booking.summary || '', selectedType?.iCalUrl || '');
                      const status = getBookingInvitationStatus(booking);

                      return (
                        <button
                          key={fallbackId}
                          type="button"
                          onClick={() => setDetailsBooking(booking)}
                          className={`w-full text-left px-2.5 py-2 bg-white border border-gray-200 border-l-[3px] ${bookingBorderClass(
                            status
                          )} rounded-md shadow-sm hover:shadow-md transition-shadow`}
                        >
                          <div
                            className="text-[10px] font-bold text-gray-700 truncate"
                            title={`Booked via ${providerName}`}
                          >
                            Booked via {providerName}
                          </div>
                          <div className="text-[10px] text-gray-600 mt-0.5 font-medium">
                            {formatBookingDateRange(booking.start, booking.end)}
                          </div>
                          <div
                            className={`text-[9px] mt-1 leading-tight font-semibold ${
                              status === 'invited'
                                ? 'text-red-600'
                                : status === 'ready_for_reservations'
                                  ? 'text-emerald-700'
                                  : 'text-vailo-teal'
                            }`}
                          >
                            {bookingStatusLabel(status)}
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="mt-4 px-2 py-1.5 bg-emerald-50 text-emerald-700 text-xs font-medium rounded opacity-0 group-hover:opacity-100 transition-opacity text-center border border-emerald-100">
                      Available
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {detailsBooking && detailsProvider && (
        <CalendarBookingDetailsModal
          booking={detailsBooking}
          providerLabel={detailsProvider}
          languages={languages}
          saving={savingDetails}
          onClose={() => setDetailsBooking(null)}
          onSave={(payload) => void saveBookingDetails(detailsBooking, payload)}
        />
      )}

      {resetRangeOpen && (
        <ResetBookingsDateRangeModal
          scopeLabel={selectedType?.propertyTypeName || 'this unit'}
          bookings={resetScopeBookings}
          onClose={() => setResetRangeOpen(false)}
          onConfirm={handleResetDateRange}
        />
      )}
    </div>
  );
}
