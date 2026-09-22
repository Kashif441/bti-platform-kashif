export const getToken = () => localStorage.getItem('bti_token');
export const setToken = (token) => localStorage.setItem('bti_token', token);
export const removeToken = () => localStorage.removeItem('bti_token');
