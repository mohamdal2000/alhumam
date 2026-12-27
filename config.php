<?php
/**
 * Al Humam Advanced Contracting – Secure Configuration File
 *
 * This configuration file isolates sensitive credentials from execution logic.
 * For production deployment, set environment variables or update the values below.
 */

// Prevent direct web access to config file
if (basename($_SERVER['PHP_SELF']) === basename(__FILE__)) {
    header('HTTP/1.1 403 Forbidden');
    exit('Access denied.');
}

return [
    // Database Configuration (PDO)
    'db' => [
        'host'    => getenv('DB_HOST') ?: 'sql301.ezyro.com',
        'name'    => getenv('DB_NAME') ?: 'ezyro_43176902_alhumam',
        'user'    => getenv('DB_USER') ?: 'ezyro_43176902',
        'pass'    => getenv('DB_PASS') ?: 'Nero@7944874',
        'charset' => 'utf8mb4',
    ],

    // Email Notification Configuration (Department Routing)
    'mail' => [
        'admin_email'   => getenv('ADMIN_EMAIL') ?: 'info@alhumam.com.sa',
        'sales_email'   => getenv('SALES_EMAIL') ?: 'sales@alhumam.com.sa',
        'careers_email' => getenv('CAREERS_EMAIL') ?: 'careers@alhumam.com.sa',
        'sender_name'   => 'شركة الهمام المتقدمة | Al Humam Advanced',
        'sender_mail'   => 'noreply@alhumam.com.sa',
    ],

    // Security & Anti-Spam Tuning
    'security' => [
        'min_submit_seconds' => 2.5,  // Submissions faster than this are blocked as bots
        'max_rate_per_hour'  => 5,    // Max submissions per IP within 1 hour window
        'enable_db_logging'  => true, // Safely record leads to MySQL if available
    ],
];
