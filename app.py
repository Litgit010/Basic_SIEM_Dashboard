from flask import Flask, render_template, request
from flask_socketio import SocketIO, emit
import win32evtlog
import win32con
import time
import logging

app = Flask(__name__, template_folder='templates', static_folder='static')
app.config['SECRET_KEY'] = 'secret!'
socketio = SocketIO(app, cors_allowed_origins="*")

# Set up logging
logging.basicConfig(level=logging.DEBUG)

EVENT_TYPE_MAP = {
    win32con.EVENTLOG_ERROR_TYPE: 'Error',
    win32con.EVENTLOG_WARNING_TYPE: 'Warning',
    win32con.EVENTLOG_INFORMATION_TYPE: 'Information',
    getattr(win32con, 'EVENTLOG_AUDIT_SUCCESS', 0x0004): 'Audit Success',
    getattr(win32con, 'EVENTLOG_AUDIT_FAILURE', 0x0008): 'Audit Failure',
}

def read_event_log(logtype='System', limit=200, filters=None):
    try:
        hand = win32evtlog.OpenEventLog(None, logtype)
        app.logger.debug(f"Successfully opened {logtype} log")
    except Exception as e:
        error_msg = f'Failed to open log {logtype}: {str(e)}'
        app.logger.error(error_msg)
        return {'error': error_msg}
    
    flags = win32evtlog.EVENTLOG_BACKWARDS_READ | win32evtlog.EVENTLOG_SEQUENTIAL_READ
    events, read = [], 0
    
    try:
        while True:
            batch = win32evtlog.ReadEventLog(hand, flags, 0)
            if not batch:
                app.logger.debug("No more events in batch")
                break
                
            for ev in batch:
                if read >= limit: 
                    break
                    
                ev_time = ev.TimeGenerated.Format() if hasattr(ev, 'TimeGenerated') and ev.TimeGenerated else None
                ev_id = ev.EventID & 0xFFFF if hasattr(ev, 'EventID') else None
                ev_type = EVENT_TYPE_MAP.get(ev.EventType, str(ev.EventType))
                
                message = None
                if hasattr(ev, 'StringInserts') and ev.StringInserts:
                    try:
                        message = '\n'.join([str(s) for s in ev.StringInserts if s])
                    except Exception:
                        message = str(ev.StringInserts)
                else:
                    message = getattr(ev, 'Message', '') or ''
                
                event = {
                    'record_number': getattr(ev, 'RecordNumber', None),
                    'time_generated': ev_time,
                    'source': getattr(ev, 'SourceName', None),
                    'event_id': ev_id,
                    'event_type': ev_type,
                    'category': getattr(ev, 'EventCategory', None),
                    'message': message,
                }
                
                if filters:
                    if filters.get('event_id') and str(event['event_id']) != str(filters['event_id']):
                        continue
                    if filters.get('source') and filters['source'].lower() not in (event['source'] or '').lower():
                        continue
                    if filters.get('text') and filters['text'].lower() not in (event['message'] or '').lower():
                        continue
                
                events.append(event)
                read += 1
                
            if read >= limit: 
                break
                
    except Exception as e:
        error_msg = f'Read error: {str(e)}'
        app.logger.error(error_msg)
        return {'events': events, 'error': error_msg}
    finally:
        win32evtlog.CloseEventLog(hand)
    
    app.logger.debug(f"Retrieved {len(events)} events from {logtype} log")
    return {'events': events}

@app.route('/')
def index():
    return render_template('index.html')

@socketio.on('request_logs')
def handle_request(data):
    log = data.get('log', 'System')
    limit = int(data.get('limit', 200))
    filters = {
        'event_id': data.get('event_id'), 
        'source': data.get('source'), 
        'text': data.get('text')
    }
    
    app.logger.debug(f"Request received: log={log}, limit={limit}, filters={filters}")
    result = read_event_log(logtype=log, limit=limit, filters=filters)
    emit('logs', result)

if __name__ == '__main__':
    app.logger.info("Starting Windows Event Log Dashboard server...")
    socketio.run(app, host='127.0.0.1', port=5000, debug=True)