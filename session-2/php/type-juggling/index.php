<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$expectedHash = md5('240610708');
$password = $_POST['password'] ?? '';
$providedHash = md5((string)$password);
$looseMatch = ($providedHash == $expectedHash);
$strictMatch = ($providedHash === $expectedHash);
$flag = null;

if ($looseMatch) {
    $token = $_COOKIE['lab_instance'] ?? '';
    $body = json_encode(['instance_token' => $token], JSON_THROW_ON_ERROR);
    $options = [
        'http' => [
            'method' => 'POST',
            'header' => "Content-Type: application/json\r\nX-Lab-Internal: " . getenv('PHP_INTERNAL_SECRET') . "\r\n",
            'content' => $body,
            'timeout' => 2,
            'ignore_errors' => true,
        ],
    ];
    $context = stream_context_create($options);
    $raw = @file_get_contents('http://127.0.0.1:5000/internal/php-win', false, $context);
    if ($raw !== false) {
        $result = json_decode($raw, true);
        $flag = $result['flag'] ?? null;
    }
}

echo json_encode([
    'runtime' => PHP_VERSION,
    'provided_md5' => $providedHash,
    'expected_md5' => $expectedHash,
    'loose_match' => $looseMatch,
    'strict_match' => $strictMatch,
    'flag' => $flag,
    'message' => $looseMatch ? 'Loose comparison accepted this value.' : 'Invalid password.',
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
