const socket = io();
const logSelect = document.getElementById('logSelect');
const limitInput = document.getElementById('limitInput');
const eventIdInput = document.getElementById('eventIdInput');
const sourceInput = document.getElementById('sourceInput');
const textInput = document.getElementById('textInput');
const refreshBtn = document.getElementById('refreshBtn');
const clearBtn = document.getElementById('clearBtn');
const tableBody = document.querySelector('#logTable tbody');
const tableInfo = document.getElementById('tableInfo');
const connectionStatus = document.getElementById('connectionStatus');

let pieChart = null;
let timelineChart = null;

// Initialize the page
function initPage() {
    // Set up event listeners
    refreshBtn.addEventListener('click', requestLogs);
    clearBtn.addEventListener('click', clearFilters);
    
    // Request logs when page loads
    requestLogs();
    
    // Set up socket event handlers
    socket.on('connect', () => {
        updateConnectionStatus('connected', 'Connected to server');
    });
    
    socket.on('disconnect', () => {
        updateConnectionStatus('error', 'Disconnected from server');
    });
    
    socket.on('connect_error', (error) => {
        updateConnectionStatus('error', 'Connection error: ' + error.message);
    });
    
    socket.on('logs', handleLogData);
}

// Request logs from server
function requestLogs() {
    const filters = {
        log: logSelect.value,
        limit: parseInt(limitInput.value) || 200,
        event_id: eventIdInput.value,
        source: sourceInput.value,
        text: textInput.value
    };
    
    updateConnectionStatus('', 'Requesting logs...');
    socket.emit('request_logs', filters);
}

// Clear all filters
function clearFilters() {
    eventIdInput.value = '';
    sourceInput.value = '';
    textInput.value = '';
    requestLogs();
}

// Handle incoming log data
function handleLogData(data) {
    updateConnectionStatus('connected', 'Receiving live data');
    
    if (data.error) {
        showError('Error: ' + data.error);
        return;
    }
    
    const events = data.events || [];
    renderTable(events);
    renderPieChart(events);
    renderTimelineChart(events);
    updateTableInfo(events.length);
}

// Render events table
function renderTable(events) {
    if (events.length === 0) {
        tableBody.innerHTML = '<tr><td colspan="5" class="no-data">No events found matching your filters</td></tr>';
        return;
    }
    
    let html = '';
    events.forEach(ev => {
        html += `
            <tr>
                <td>${ev.time_generated || 'N/A'}</td>
                <td>${ev.source || 'N/A'}</td>
                <td>${ev.event_id || 'N/A'}</td>
                <td>${ev.event_type || 'N/A'}</td>
                <td><pre class="msg">${escapeHtml(ev.message || 'No message')}</pre></td>
            </tr>
        `;
    });
    
    tableBody.innerHTML = html;
}

// Render pie chart of event types
// Render pie chart of event types
// Render pie chart of event types
function renderPieChart(events) {
    const counts = {};
    
    events.forEach(e => {
        // Handle cases where event_type might be null, undefined, or empty
        const eventType = e.event_type || 'Unknown';
        counts[eventType] = (counts[eventType] || 0) + 1;
    });
    
    const labels = Object.keys(counts);
    const values = labels.map(l => counts[l]);
    
    const ctx = document.getElementById('typePie').getContext('2d');
    if (pieChart) pieChart.destroy();
    
    // Don't render chart if no data
    if (labels.length === 0) {
        // Show a message instead of an empty chart
        document.getElementById('typePie').parentNode.innerHTML = `
            <h3>Event Types Distribution</h3>
            <div class="no-data" style="height: 250px; display: flex; align-items: center; justify-content: center;">
                No event type data available
            </div>
        `;
        return;
    }
    
    // Assign specific colors based on event type
    const getColorForEventType = (eventType) => {
        switch(eventType.toLowerCase()) {
            case 'information':
                return '#3182CE'; // Blue
            case 'warning':
                return '#E53E3E'; // Red
            case 'error':
                return '#38A169'; // Green
            case 'audit success':
                return '#D69E2E'; // Yellow/Amber
            case 'audit failure':
                return '#805AD5'; // Purple
            case 'unknown':
                return '#718096'; // Gray for unknown types
            case '0':
                return '#A0AEC0'; // Light gray for numeric 0 types
            default:
                // For any other unexpected values
                return '#CBD5E0'; // Very light gray
        }
    };
    
    // Convert "0" to a more descriptive label for display
    const displayLabels = labels.map(label => {
        if (label === '0') return 'Unknown Type (0)';
        if (label === 'Unknown') return 'Unknown Type';
        return label;
    });
    
    const backgroundColors = labels.map(getColorForEventType);
    
    pieChart = new Chart(ctx, {
        type: 'pie',
        data: {
            labels: displayLabels, // Use the display labels with better text
            datasets: [{
                data: values,
                backgroundColor: backgroundColors,
                borderColor: 'rgba(13, 2, 33, 0.8)',
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            plugins: {
                legend: {
                    position: 'right',
                    labels: {
                        color: '#e9d8fd',
                        font: {
                            size: 12
                        }
                    }
                },
                title: {
                    display: false
                },
                // Add tooltip configuration
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            const label = context.label || '';
                            const value = context.raw || 0;
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const percentage = Math.round((value / total) * 100);
                            return `${label}: ${value} (${percentage}%)`;
                        }
                    }
                }
            }
        }
    });
}

// Render timeline chart
function renderTimelineChart(events) {
    // Group events by time (for example, by hour)
    const hourlyCounts = {};
    
    events.forEach(event => {
        if (!event.time_generated) return;
        
        try {
            // Extract just the hour from the timestamp
            const timeStr = event.time_generated;
            const hour = timeStr.split(':')[0]; // Simple approach - might need adjustment based on actual time format
            
            hourlyCounts[hour] = (hourlyCounts[hour] || 0) + 1;
        } catch (e) {
            console.error('Error parsing time:', e);
        }
    });
    
    // Sort by time and prepare data
    const sortedTimes = Object.keys(hourlyCounts).sort();
    const data = sortedTimes.map(time => hourlyCounts[time]);
    
    const ctx = document.getElementById('timelineChart').getContext('2d');
    if (timelineChart) timelineChart.destroy();
    
    // Don't render chart if no data
    if (sortedTimes.length === 0) {
        return;
    }
    
    timelineChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: sortedTimes,
            datasets: [{
                label: 'Events',
                data,
                borderColor: '#9f7aea',
                backgroundColor: 'rgba(159, 122, 234, 0.1)',
                tension: 0.3,
                fill: true,
                pointBackgroundColor: '#6b46c1',
                pointBorderColor: '#e9d8fd',
                pointRadius: 4,
                pointHoverRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            scales: {
                y: {
                    beginAtZero: true,
                    grid: {
                        color: 'rgba(107, 70, 193, 0.2)'
                    },
                    ticks: {
                        color: '#d6bcfa'
                    }
                },
                x: {
                    grid: {
                        color: 'rgba(107, 70, 193, 0.2)'
                    },
                    ticks: {
                        color: '#d6bcfa'
                    }
                }
            },
            plugins: {
                legend: {
                    labels: {
                        color: '#e9d8fd'
                    }
                }
            }
        }
    });
}

// Update table information text
function updateTableInfo(count) {
    tableInfo.textContent = `Showing ${count} events`;
}

// Update connection status indicator
function updateConnectionStatus(status, message) {
    connectionStatus.className = 'connection-status ' + status;
    connectionStatus.innerHTML = `<span class="status-indicator"></span> ${message}`;
}

// Show error message
function showError(message) {
    updateConnectionStatus('error', message);
    
    // Also show in table
    tableBody.innerHTML = `<tr><td colspan="5" class="no-data">${message}</td></tr>`;
    updateTableInfo(0);
}

// Utility function to escape HTML
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Initialize the application when the page loads
document.addEventListener('DOMContentLoaded', initPage);