import React, { createContext, useContext, useState, useEffect } from 'react';

const StoreContext = createContext();

const getTodayDateString = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const getLocalState = () => {
  const currentDate = getTodayDateString();
  const points = parseInt(localStorage.getItem('love_points_total') || '0', 10);
  const pointHistory = JSON.parse(localStorage.getItem('love_points_log') || '[]');
  const missingFoods = JSON.parse(localStorage.getItem('missing_foods') || '[]');
  const lastOpenedDate = localStorage.getItem('last_opened_date') || currentDate;
  const lastUpdated = parseInt(localStorage.getItem('last_updated') || '0', 10);

  const logs = {};
  const quizzes = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key) {
      if (key.startsWith('log_')) {
        const date = key.replace('log_', '');
        try {
          logs[date] = JSON.parse(localStorage.getItem(key));
        } catch (e) {}
      } else if (key.startsWith('quiz_passed_')) {
        const date = key.replace('quiz_passed_', '');
        quizzes[date] = localStorage.getItem(key) === 'true';
      }
    }
  }

  return {
    points,
    pointHistory,
    missingFoods,
    logs,
    quizzes,
    lastOpenedDate,
    lastUpdated
  };
};

const saveLocalState = (state) => {
  localStorage.setItem('love_points_total', state.points.toString());
  localStorage.setItem('love_points_log', JSON.stringify(state.pointHistory || []));
  localStorage.setItem('missing_foods', JSON.stringify(state.missingFoods || []));
  localStorage.setItem('last_opened_date', state.lastOpenedDate || getTodayDateString());
  localStorage.setItem('last_updated', (state.lastUpdated || 0).toString());

  // Clear existing log and quiz keys in localStorage
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && (key.startsWith('log_') || key.startsWith('quiz_passed_'))) {
      localStorage.removeItem(key);
    }
  }

  // Save new logs and quizzes
  if (state.logs) {
    Object.keys(state.logs).forEach(date => {
      localStorage.setItem(`log_${date}`, JSON.stringify(state.logs[date]));
    });
  }
  if (state.quizzes) {
    Object.keys(state.quizzes).forEach(date => {
      localStorage.setItem(`quiz_passed_${date}`, state.quizzes[date] ? 'true' : 'false');
    });
  }
};

export const StoreProvider = ({ children }) => {
  const [today, setToday] = useState(getTodayDateString());
  
  // State variables
  const [logs, setLogs] = useState([]);
  const [points, setPoints] = useState(0);
  const [pointHistory, setPointHistory] = useState([]);
  const [quizPassed, setQuizPassed] = useState(false);
  const [missingFoods, setMissingFoods] = useState([]);
  const togetherSince = "2025-08-18";

  // Sync state
  const [syncCode, setSyncCode] = useState(() => localStorage.getItem('sync_code') || '');
  const [syncStatus, setSyncStatus] = useState('idle'); // 'idle' | 'syncing' | 'success' | 'error'
  const [syncError, setSyncError] = useState('');

  // Fetch / Push helpers
  const getSanitizedCode = (code = syncCode) => {
    return code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  };

  const getSyncUrl = (sanitizedCode) => {
    return `https://kvdb.io/PzGfUnzdoXZKq8hC7F7EUp/${sanitizedCode}`;
  };

  const pushLocalStateToCloud = async (code = syncCode) => {
    if (!code) return;
    const sanitizedCode = getSanitizedCode(code);
    if (!sanitizedCode) return;

    try {
      const localState = getLocalState();
      await fetch(getSyncUrl(sanitizedCode), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localState)
      });
      setSyncStatus('success');
    } catch (err) {
      console.error('Background sync push failed:', err);
      setSyncStatus('error');
      setSyncError('Sync pending (offline)');
    }
  };

  const syncWithCloud = async (code = syncCode) => {
    if (!code) return;
    
    setSyncStatus('syncing');
    setSyncError('');
    
    const sanitizedCode = getSanitizedCode(code);
    if (!sanitizedCode) {
      setSyncStatus('error');
      setSyncError('Invalid passcode format');
      return;
    }

    const url = getSyncUrl(sanitizedCode);

    try {
      const response = await fetch(url);
      let cloudState = null;
      if (response.status === 200) {
        cloudState = await response.json();
      } else if (response.status === 404) {
        cloudState = null;
      } else {
        throw new Error(`Sync server error (${response.status})`);
      }

      const localState = getLocalState();

      if (!cloudState) {
        // Cloud is empty, initialize it with local state
        const now = Date.now();
        const updatedLocalState = { ...localState, lastUpdated: now };
        localStorage.setItem('last_updated', now.toString());
        await fetch(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatedLocalState)
        });
        setSyncStatus('success');
        return;
      }

      const cloudUpdated = cloudState.lastUpdated || 0;
      const localUpdated = localState.lastUpdated || 0;

      if (cloudUpdated > localUpdated) {
        // Cloud is newer -> Pull
        saveLocalState(cloudState);
        
        // Update local React state to reflect cloud
        setPoints(cloudState.points);
        setPointHistory(cloudState.pointHistory || []);
        setMissingFoods(cloudState.missingFoods || []);
        
        const currentDate = getTodayDateString();
        const todayLogs = cloudState.logs?.[currentDate] || [];
        setLogs(todayLogs);
        
        const todayQuiz = cloudState.quizzes?.[currentDate] || false;
        setQuizPassed(todayQuiz);
        
        setSyncStatus('success');
      } else if (localUpdated > cloudUpdated) {
        // Local is newer -> Push
        await fetch(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(localState)
        });
        setSyncStatus('success');
      } else {
        // Already in sync
        setSyncStatus('success');
      }
    } catch (err) {
      console.error('Sync failed:', err);
      setSyncStatus('error');
      setSyncError(err.message || 'Network error');
    }
  };

  const updateSyncCode = (newCode) => {
    localStorage.setItem('sync_code', newCode);
    setSyncCode(newCode);
    if (newCode) {
      syncWithCloud(newCode);
    } else {
      setSyncStatus('idle');
      setSyncError('');
    }
  };

  const disconnectSync = () => {
    localStorage.removeItem('sync_code');
    localStorage.removeItem('last_updated');
    setSyncCode('');
    setSyncStatus('idle');
    setSyncError('');
  };

  // Initialize data on mount and handle date changes
  useEffect(() => {
    const currentDate = getTodayDateString();
    setToday(currentDate);

    // 1. Load Quiz
    const savedQuiz = localStorage.getItem(`quiz_passed_${currentDate}`);
    setQuizPassed(savedQuiz === 'true');

    // 2. Load Points
    const savedPoints = parseInt(localStorage.getItem('love_points_total') || '0', 10);
    setPoints(savedPoints);

    // 3. Load Point History
    const savedHistory = JSON.parse(localStorage.getItem('love_points_log') || '[]');
    setPointHistory(savedHistory);

    // 4. Load Today's Logs
    const savedLogs = JSON.parse(localStorage.getItem(`log_${currentDate}`) || '[]');
    setLogs(savedLogs);

    // 5. Load Missing Foods
    const savedMissingFoods = JSON.parse(localStorage.getItem('missing_foods') || '[]');
    setMissingFoods(savedMissingFoods);

    let earnedExtraPoints = false;
    const lastOpenedDate = localStorage.getItem('last_opened_date');
    if (lastOpenedDate && lastOpenedDate !== currentDate) {
      const lastLogs = JSON.parse(localStorage.getItem(`log_${lastOpenedDate}`) || '[]');
      const lastKcal = lastLogs.reduce((sum, item) => sum + (item.kcal * item.portion), 0);
      
      let earned = 0;
      if (lastKcal <= 1600) {
        earned = Math.floor((1600 - lastKcal) / 2);
      }
      
      if (earned > 0) {
        const alreadyRewarded = savedHistory.find(h => h.date === lastOpenedDate);
        if (!alreadyRewarded) {
          const newTotal = savedPoints + earned;
          const newHistory = [...savedHistory, { date: lastOpenedDate, points_earned: earned }];
          
          setPoints(newTotal);
          setPointHistory(newHistory);
          
          localStorage.setItem('love_points_total', newTotal.toString());
          localStorage.setItem('love_points_log', JSON.stringify(newHistory));
          earnedExtraPoints = true;
        }
      }
    }
    
    localStorage.setItem('last_opened_date', currentDate);

    if (earnedExtraPoints) {
      localStorage.setItem('last_updated', Date.now().toString());
    }

    // Now, if syncCode is set, run initial sync!
    const savedSyncCode = localStorage.getItem('sync_code') || '';
    if (savedSyncCode) {
      syncWithCloud(savedSyncCode);
    }
    
    // Check for date rollover while app is open
    const interval = setInterval(() => {
      const now = getTodayDateString();
      if (now !== currentDate) {
        window.location.reload();
      }
    }, 60000);

    return () => clearInterval(interval);
  }, []);

  // Actions
  const passQuiz = () => {
    localStorage.setItem(`quiz_passed_${today}`, 'true');
    setQuizPassed(true);
    
    const now = Date.now();
    localStorage.setItem('last_updated', now.toString());
    pushLocalStateToCloud();
  };

  const addLog = (food, portion) => {
    const newLog = { food, portion, kcal: food.kcalPerPortion };
    const newLogs = [...logs, newLog];
    setLogs(newLogs);
    localStorage.setItem(`log_${today}`, JSON.stringify(newLogs));
    
    const now = Date.now();
    localStorage.setItem('last_updated', now.toString());
    pushLocalStateToCloud();
  };

  const deleteLog = (index) => {
    const newLogs = [...logs];
    newLogs.splice(index, 1);
    setLogs(newLogs);
    localStorage.setItem(`log_${today}`, JSON.stringify(newLogs));
    
    const now = Date.now();
    localStorage.setItem('last_updated', now.toString());
    pushLocalStateToCloud();
  };
  
  const getLogsForDate = (dateStr) => {
    return JSON.parse(localStorage.getItem(`log_${dateStr}`) || '[]');
  };

  const addMissingFood = (foodName) => {
    const newMissingFoods = [...missingFoods, { name: foodName, date: today }];
    setMissingFoods(newMissingFoods);
    localStorage.setItem('missing_foods', JSON.stringify(newMissingFoods));
    
    // Earn 100 points
    const newTotal = points + 100;
    setPoints(newTotal);
    const newHistory = [...pointHistory, { date: today, points_earned: 100, note: `Recorded missing food: ${foodName}` }];
    setPointHistory(newHistory);
    localStorage.setItem('love_points_total', newTotal.toString());
    localStorage.setItem('love_points_log', JSON.stringify(newHistory));
    
    const now = Date.now();
    localStorage.setItem('last_updated', now.toString());
    pushLocalStateToCloud();
  };

  const addPoints = (amount, note = 'Earned Points') => {
    const newTotal = points + amount;
    setPoints(newTotal);
    const newHistory = [...pointHistory, { date: today, points_earned: amount, note: note }];
    setPointHistory(newHistory);
    localStorage.setItem('love_points_total', newTotal.toString());
    localStorage.setItem('love_points_log', JSON.stringify(newHistory));
    
    const now = Date.now();
    localStorage.setItem('last_updated', now.toString());
    pushLocalStateToCloud();
  };

  const deductPoints = (amount, note) => {
    const newTotal = points - amount;
    setPoints(newTotal);
    const newHistory = [...pointHistory, { date: today, points_earned: -amount, note: note }];
    setPointHistory(newHistory);
    localStorage.setItem('love_points_total', newTotal.toString());
    localStorage.setItem('love_points_log', JSON.stringify(newHistory));
    
    const now = Date.now();
    localStorage.setItem('last_updated', now.toString());
    pushLocalStateToCloud();
  };

  const currentKcal = logs.reduce((sum, item) => sum + (item.kcal * item.portion), 0);

  return (
    <StoreContext.Provider value={{
      today,
      logs,
      points,
      pointHistory,
      quizPassed,
      missingFoods,
      togetherSince,
      currentKcal,
      passQuiz,
      addLog,
      deleteLog,
      getLogsForDate,
      addPoints,
      deductPoints,
      addMissingFood,
      
      // Sync exports
      syncCode,
      syncStatus,
      syncError,
      updateSyncCode,
      disconnectSync,
      syncWithCloud
    }}>
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = () => useContext(StoreContext);
