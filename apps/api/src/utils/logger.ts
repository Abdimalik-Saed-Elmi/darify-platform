// ANSI color codes for terminal output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  
  // Text colors
  black: '\x1b[30m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  gray: '\x1b[90m',
  
  // Background colors
  bgBlack: '\x1b[40m',
  bgRed: '\x1b[41m',
  bgGreen: '\x1b[42m',
  bgYellow: '\x1b[43m',
  bgBlue: '\x1b[44m',
  bgMagenta: '\x1b[45m',
  bgCyan: '\x1b[46m',
  bgWhite: '\x1b[47m',
  bgGray: '\x1b[100m',
};

// Helper functions for colored text
const colorize = (text: string, color: string): string => {
  return `${color}${text}${colors.reset}`;
};

const bgColorize = (text: string, bgColor: string, textColor: string = colors.white): string => {
  return `${bgColor}${textColor}${colors.bright}${text}${colors.reset}`;
};

// Format timestamp
const getTimestamp = () => {
  const now = new Date();
  return now.toLocaleTimeString('en-US', { 
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
};

// Logger class with beautiful formatting
class Logger {
  private static formatMessage(level: string, icon: string, message: string, data?: any) {
    const timestamp = colorize(`[${getTimestamp()}]`, colors.gray);
    const levelTag = this.getLevelTag(level);
    const iconTag = icon;
    
    let output = `${timestamp} ${levelTag} ${iconTag} ${message}`;
    
    if (data !== undefined) {
      if (typeof data === 'object') {
        output += '\n' + colorize(JSON.stringify(data, null, 2), colors.gray);
      } else {
        output += colorize(` ${data}`, colors.cyan);
      }
    }
    
    return output;
  }

  private static getLevelTag(level: string): string {
    switch (level) {
      case 'INFO':
        return bgColorize(' INFO ', colors.bgBlue, colors.white);
      case 'SUCCESS':
        return bgColorize(' ✓ ', colors.bgGreen, colors.white);
      case 'WARN':
        return bgColorize(' WARN ', colors.bgYellow, colors.black);
      case 'ERROR':
        return bgColorize(' ERROR ', colors.bgRed, colors.white);
      case 'DEBUG':
        return bgColorize(' DEBUG ', colors.bgMagenta, colors.white);
      case 'DATABASE':
        return bgColorize(' DB ', colors.bgCyan, colors.black);
      case 'REQUEST':
        return bgColorize(' REQ ', colors.bgBlue, colors.white);
      default:
        return bgColorize(` ${level} `, colors.bgGray, colors.white);
    }
  }

  static info(message: string, data?: any) {
    console.log(this.formatMessage('INFO', '📘', colorize(message, colors.blue), data));
  }

  static success(message: string, data?: any) {
    console.log(this.formatMessage('SUCCESS', '✅', colorize(message, colors.green), data));
  }

  static warn(message: string, data?: any) {
    console.log(this.formatMessage('WARN', '⚠️', colorize(message, colors.yellow), data));
  }

  static error(message: string, error?: any) {
    console.log(this.formatMessage('ERROR', '❌', colorize(message, colors.red)));
    if (error) {
      if (error instanceof Error) {
        console.log(colorize(error.stack || error.message, colors.red));
      } else {
        console.log(colorize(JSON.stringify(error, null, 2), colors.red));
      }
    }
  }

  static debug(message: string, data?: any) {
    if (process.env.NODE_ENV === 'development') {
      console.log(this.formatMessage('DEBUG', '🔍', colorize(message, colors.magenta), data));
    }
  }

  static database(message: string, query?: any) {
    if (process.env.NODE_ENV === 'development' && process.env.LOG_QUERIES === 'true') {
      console.log(this.formatMessage('DATABASE', '🗄️', colorize(message, colors.cyan)));
      if (query) {
        console.log(colorize(JSON.stringify(query, null, 2), colors.gray));
      }
    }
  }

  static request(method: string, path: string, status?: number, duration?: number) {
    const methodColor = this.getMethodColor(method);
    const getStatusColorFunc = status ? this.getStatusColor(status) : null;
    const durationStr = duration ? colorize(`(${duration}ms)`, colors.gray) : '';
    
    const timestamp = colorize(`[${getTimestamp()}]`, colors.gray);
    const methodTag = methodColor(` ${method.padEnd(6)} `);
    const statusTag = status && getStatusColorFunc ? getStatusColorFunc(` ${status} `) : '';
    
    console.log(`${timestamp} ${this.getLevelTag('REQUEST')} ${methodTag} ${colorize(path, colors.white)} ${statusTag} ${durationStr}`);
  }

  private static getMethodColor(method: string): (text: string) => string {
    switch (method.toUpperCase()) {
      case 'GET':
        return (text: string) => bgColorize(text, colors.bgBlue, colors.white);
      case 'POST':
        return (text: string) => bgColorize(text, colors.bgGreen, colors.white);
      case 'PUT':
        return (text: string) => bgColorize(text, colors.bgYellow, colors.black);
      case 'DELETE':
        return (text: string) => bgColorize(text, colors.bgRed, colors.white);
      case 'PATCH':
        return (text: string) => bgColorize(text, colors.bgMagenta, colors.white);
      default:
        return (text: string) => bgColorize(text, colors.bgGray, colors.white);
    }
  }

  private static getStatusColor(status: number): (text: string) => string {
    if (status >= 200 && status < 300) {
      return (text: string) => bgColorize(text, colors.bgGreen, colors.white);
    } else if (status >= 300 && status < 400) {
      return (text: string) => bgColorize(text, colors.bgYellow, colors.black);
    } else if (status >= 400 && status < 500) {
      return (text: string) => bgColorize(text, colors.bgYellow, colors.black);
    } else {
      return (text: string) => bgColorize(text, colors.bgRed, colors.white);
    }
  }

  static separator() {
    console.log(colorize('─'.repeat(80), colors.gray));
  }

  static header(title: string) {
    console.log('\n' + bgColorize(` ${title} `, colors.bgBlue, colors.white) + '\n');
  }

  static serverStart(port: number, env: string) {
    console.log('\n');
    this.separator();
    console.log(bgColorize(' 🚀 SERVER STARTED SUCCESSFULLY ', colors.bgGreen, colors.black));
    this.separator();
    console.log(`  ${colorize('Port:', colors.cyan)}        ${colorize(port.toString(), colors.white + colors.bright)}`);
    console.log(`  ${colorize('Environment:', colors.cyan)} ${colorize(env, colors.white + colors.bright)}`);
    console.log(`  ${colorize('Health:', colors.cyan)}      ${colorize(`http://localhost:${port}/health`, colors.blue)}`);
    console.log(`  ${colorize('Time:', colors.cyan)}        ${colorize(getTimestamp(), colors.white + colors.bright)}`);
    this.separator();
    console.log('\n');
  }

  static databaseConnected() {
    console.log(bgColorize(' ✅ DATABASE CONNECTED ', colors.bgGreen, colors.black));
  }

  static routesMounted(routes: { path: string; description: string }[]) {
    console.log(bgColorize(' 📍 ROUTES MOUNTED ', colors.bgBlue, colors.white));
    routes.forEach(route => {
      console.log(`   ${colorize('→', colors.cyan)} ${colorize(route.path.padEnd(25), colors.white)} ${colorize(route.description, colors.gray)}`);
    });
    console.log('');
  }
}

export default Logger;
